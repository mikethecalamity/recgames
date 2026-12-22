import { describe, expect, it } from "vitest";
import { addDays, mondayOf } from "./dates";
import {
  checkGames,
  DEFAULT_SETTINGS,
  generate,
  improve,
  issuesOf,
  meetingsLine,
  planSeason,
  readSettings,
  type Game,
  type Settings,
  type Setup,
} from "./season-build";
import { solveSeason } from "./season-solver";

// Monday and Wednesday nights, 2 courts × 2 times
const setup = (n: number, weeks: number, holiday?: number): Setup => ({
  teams: Array.from({ length: n }, (_, i) => ({ id: `Heron ${i + 1}`, name: `Heron ${i + 1}`, division: null })),
  hasDivisions: false,
  nights: Array.from({ length: weeks * 2 }, (_, i) => ({
    dayId: `d${i}`,
    date: addDays("2026-03-02", 7 * Math.floor(i / 2) + 2 * (i % 2)),
    slots: ["18:00", "19:00"].map((time) => ({ id: time, time })),
    places: [1, 2].map((c) => ({ key: `c${c}`, courtId: `c${c}`, label: `Court ${c}` })),
  })).filter((_, i) => i !== holiday),
  apart: [],
  requests: [],
});

// No time budget: one run per effort level, so these never wait
const build = (s: Setup, settings: Partial<Settings> = {}, locked: Game[] = []) => {
  let games: Game[] = [];
  generate(s, { ...DEFAULT_SETTINGS, ...settings }, locked, "low", (g) => (games = g ?? games));
  return games;
};

const spread = (list: number[]) => Math.max(...list) - Math.min(...list);

/** The hard checks, and how good the rest came out. */
function check(s: Setup, games: Game[]) {
  expect(() => checkGames(s, games)).not.toThrow();
  expect(issuesOf(s, games).filter((i) => i.level === "error")).toEqual([]);
  const night = new Map(s.nights.map((n) => [n.dayId, n]));
  const weeks = [...new Set(s.nights.map((n) => mondayOf(n.date)))];
  const mine = s.teams.map((t) => games.filter((g) => g.home === t.id || g.away === t.id));
  for (const list of mine) expect(new Set(list.map((g) => g.night)).size).toBe(list.length);
  const perWeek = weeks.map((w) => mine.map((list) => list.filter((g) => mondayOf(night.get(g.night)!.date) === w).length));
  const meetings = s.teams.flatMap((a, i) =>
    s.teams.slice(i + 1).map((b) => mine[i].filter((g) => g.home === b.id || g.away === b.id).length),
  );
  const uneven = (keys: string[], of: (g: Game) => string) =>
    Math.max(...mine.map((list) => spread(keys.map((k) => list.filter((g) => of(g) === k).length))));
  return {
    perWeek,
    totals: spread(mine.map((l) => l.length)),
    opponents: spread(meetings),
    days: uneven(["1", "3"], (g) => String(new Date(`${night.get(g.night)!.date}T00:00:00Z`).getUTCDay())),
    times: uneven(["18:00", "19:00"], (g) => g.slot),
    courts: uneven(["c1", "c2"], (g) => g.place),
  };
}
const between = (perWeek: number[][], lo: number, hi: number) => {
  for (const x of perWeek.flat()) expect(x >= lo && x <= hi, `${x} games in a week`).toBe(true);
};

describe("two game nights a week", () => {
  for (const [n, lo, hi] of [
    [16, 1, 1],
    [8, 2, 2],
    [12, 1, 2],
  ])
    for (const weeks of [7, 10])
      it(`${n} teams over ${weeks} weeks play ${lo === hi ? lo : `${lo} or ${hi}`} a week`, () => {
        const s = setup(n, weeks);
        const q = check(s, build(s));
        between(q.perWeek, lo, hi);
        expect(q.totals).toBeLessThanOrEqual(1);
        expect(q.opponents).toBeLessThanOrEqual(1);
        expect(q.days).toBeLessThanOrEqual(n === 12 ? 2 : 1);
      });

  it("keeps 12 teams to one game a week when asked, leaving spots open", () => {
    const s = setup(12, 7);
    const games = build(s, { perWeek: 1 });
    expect(games).toHaveLength(7 * 6);
    between(check(s, games).perWeek, 1, 1);
    expect(meetingsLine(planSeason(s, { ...DEFAULT_SETTINGS, perWeek: 1 }))).toMatch("Each team plays once a week.");
  });

  it("says why a number of games a week can't work", () => {
    const problem = (n: number, perWeek: number) => planSeason(setup(n, 7), { ...DEFAULT_SETTINGS, perWeek }).problems[0]?.text;
    expect(problem(8, 3)).toBe("Teams can't play 3 games a week: there are only 2 game nights a week.");
    expect(problem(16, 2)).toMatch("needs 16 games, and a week has room for 8");
    expect(problem(12, 1)).toBeUndefined();
  });

  it("halves a week that misses a night", () => {
    const s = setup(16, 7, 5);
    const q = check(s, build(s));
    expect(q.perWeek[2].reduce((a, b) => a + b, 0)).toBe(8);
    between(q.perWeek, 0, 1);
    expect(q.totals).toBeLessThanOrEqual(1);
    const eight = setup(8, 7, 5);
    between([check(eight, build(eight)).perWeek[2]], 1, 1);
  });

  it("keeps locked games and team conflicts, and Improve never does worse", () => {
    const s = setup(12, 7);
    s.apart = [
      ["Heron 1", "Heron 2"],
      ["Heron 3", "Heron 4"],
    ];
    const locked: Game[] = [{ night: "d3", slot: "19:00", place: "c2", home: "Heron 1", away: "Heron 2", locked: true }];
    const games = build(s, {}, locked);
    expect(games).toContainEqual(locked[0]);
    check(s, games);
    let better = games;
    const steps: number[] = [];
    expect(
      improve(s, DEFAULT_SETTINGS, games, "low", (g, step) => {
        better = g ?? better;
        steps.push(step);
      }),
    ).toBe(true);
    expect(steps).toEqual([1, 2, 3]);
    expect(better).toContainEqual(locked[0]);
    check(s, better);
  });

  it("scores a team conflict on any night of the week", () => {
    const nights = [0, 1].map((day) => ({ week: 0, day, times: ["18:00"], courts: ["c1", "c2"] }));
    const teams = ["Ibis", "Teal", "Crane", "Wren"];
    // Monday clashes; Wednesday the two play each other, which is fine
    const current = [
      { week: 0, slot: 0, court: 0, home: "Ibis", away: "Crane" },
      { week: 0, slot: 0, court: 1, home: "Teal", away: "Wren" },
      { week: 1, slot: 0, court: 0, home: "Ibis", away: "Teal" },
      { week: 1, slot: 0, court: 1, home: "Crane", away: "Wren" },
    ];
    const r = solveSeason({
      teams,
      weeks: 2,
      slots: 1,
      courts: 2,
      keepApart: [["Ibis", "Teal"]],
      current,
      locked: current,
      movesPerRule: 1,
      calendar: { nights, games: [4] },
    });
    expect(r.scores.find((x) => x.rule === "keep_apart")?.value).toBe(1);
  });

  it("mirrors week 1 night by night in the final week", () => {
    const s = setup(8, 7);
    const games = build(s, { mirror: true });
    check(s, games);
    const on = (d: string, flip: boolean) =>
      games
        .filter((g) => g.night === d)
        .map((g) => {
          const time = flip ? (g.slot === "18:00" ? "19:00" : "18:00") : g.slot;
          const place = flip ? (g.place === "c1" ? "c2" : "c1") : g.place;
          return `${time} ${place} ${flip ? g.away : g.home} ${flip ? g.home : g.away}`;
        })
        .sort();
    expect(on("d12", true)).toEqual(on("d0", false));
    expect(on("d13", true)).toEqual(on("d1", false));
  });

  it("gives the same schedule for the same seed", () => {
    const teams = setup(8, 3).teams.map((t) => t.id);
    const nights = Array.from({ length: 6 }, (_, i) => ({ week: i >> 1, day: i % 2, times: ["18:00", "19:00"], courts: ["c1", "c2"] }));
    const run = () =>
      solveSeason({ teams, weeks: 6, slots: 2, courts: 2, seed: 3, movesPerRule: 50, calendar: { nights, games: [8, 8, 8] } });
    expect(run()).toEqual(run());
  });

  it("reads settings saved before games per week and the split of days", () => {
    const old = readSettings({ meetings: null, rules: DEFAULT_SETTINGS.rules.filter((r) => r !== "day_split") });
    expect(old).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({ perWeek: 2 }).perWeek).toBe(2);
    expect(readSettings({ perWeek: 9 }).perWeek).toBeNull();
  });
});
