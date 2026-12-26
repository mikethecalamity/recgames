import { describe, expect, it, vi } from "vitest";
import type { Divisions } from "./divisions";
import {
  DEFAULT_SETTINGS,
  divisionNotes,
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

// Real searches, and the machine may be busy
vi.setConfig({ testTimeout: 30_000 });

const LETTERS = ["n", "s", "e"];
/** Divisions of these sizes ("n1", "n2"… and "s1"…), a night a week, `cells` games a night over two times. */
function season(sizes: number[], weeks: number, cells = Math.floor(sizes.reduce((a, b) => a + b) / 2), over: Partial<Setup> = {}): Setup {
  const teams = sizes.flatMap((n, d) =>
    Array.from({ length: n }, (_, i) => ({ id: `${LETTERS[d]}${i + 1}`, name: `${LETTERS[d]}${i + 1}` })),
  );
  const divisions: Divisions = {
    list: sizes.map((_, d) => ({ id: LETTERS[d], name: ["North", "South", "East"][d] })),
    of: new Map(teams.map((t) => [t.id, t.id[0]])),
    counts: true,
  };
  return {
    divisions,
    teams,
    nights: Array.from({ length: weeks }, (_, i) => ({
      dayId: `d${i}`,
      date: new Date(Date.UTC(2027, 0, 5 + 7 * i)).toISOString().slice(0, 10),
      slots: [
        { id: "a", time: "18:30" },
        { id: "b", time: "19:30" },
      ],
      places: Array.from({ length: Math.ceil(cells / 2) }, (_, c) => ({ key: `c${c}`, courtId: `c${c}`, label: `Court ${c + 1}` })),
    })),
    apart: [],
    requests: [],
    ...over,
  };
}
const own: Settings = { ...DEFAULT_SETTINGS };
const first: Settings = { ...DEFAULT_SETTINGS, cross: "first" };
function make(setup: Setup, settings: Settings, locked: Game[] = []): Game[] {
  let last: Game[] = [];
  generate(setup, settings, locked, "low", (g) => g && (last = g));
  return last;
}
const crosses = (g: Game) => g.home[0] !== g.away[0];
const night = (g: Game) => Number(g.night.slice(1));
const pairs = (games: Game[]) => Map.groupBy(games, (g) => [g.home, g.away].sort().join());
const ownPairs = (sizes: number[]) => sizes.reduce((x, n) => x + (n * (n - 1)) / 2, 0);
/** The night by which every pair of a division has met */
const finished = (games: Game[], sizes: number[]) => {
  const met = [...pairs(games.filter((g) => !crosses(g))).values()].map((l) => Math.min(...l.map(night)));
  return met.length === ownPairs(sizes) ? Math.max(...met) : Infinity;
};
const noClash = (setup: Setup, games: Game[]) => expect(issuesOf(setup, games).filter((i) => i.level === "error")).toEqual([]);

describe("own division only", () => {
  it.each([[[5, 5]], [[4, 6]], [[4, 4, 4]]])("%j: never crosses, and pairs meet evenly", (sizes) => {
    const setup = season(sizes, 8);
    const games = make(setup, own);
    noClash(setup, games);
    expect(games.filter(crosses)).toEqual([]);
    expect(games).toHaveLength(8 * sizes.reduce((x, n) => x + Math.floor(n / 2), 0));
    for (const [d, n] of sizes.entries()) {
      const mine = [...pairs(games.filter((g) => g.home[0] === LETTERS[d])).values()].map((l) => l.length);
      expect(mine).toHaveLength((n * (n - 1)) / 2);
      expect(Math.max(...mine) - Math.min(...mine)).toBeLessThanOrEqual(1);
    }
  });

  it("has each pair meet as often as asked, and stops", () => {
    const setup = season([4, 6], 8);
    const games = make(setup, { ...own, meetings: 1 });
    expect(games).toHaveLength(6 + 15);
    expect([...pairs(games).values()].every((l) => l.length === 1)).toBe(true);
    expect(planSeason(season([4, 6], 4), { ...own, meetings: 1 }).problems[0].text).toContain("more nights");
  });
});

describe("finish own division first", () => {
  it.each([[[4, 4]], [[5, 5]], [[6, 6]], [[4, 6]], [[4, 4, 4]]])("%j: each plays itself once before any game between them", (sizes) => {
    const setup = season(sizes, 9);
    const games = make(setup, first);
    noClash(setup, games);
    const done = finished(games, sizes);
    expect(done).toBe(Math.max(...sizes.map((n) => (n % 2 ? n : n - 1))) - 1);
    const early = games.filter((g) => crosses(g) && night(g) <= done);
    // With two odd divisions, the teams sitting out play each other
    const odd = sizes.filter((n) => n % 2).length;
    expect(early).toHaveLength(odd === 2 ? done + 1 : 0);
    expect(games.some((g) => crosses(g) && night(g) > done)).toBe(true);
    // Nobody meets a team of another division twice while others wait
    const met = [...pairs(games.filter(crosses)).values()].map((l) => l.length);
    const possible = ownPairs([sizes.reduce((a, b) => a + b)]) - ownPairs(sizes);
    if (Math.max(...met) > 1) expect(met).toHaveLength(possible);
  });

  it("keeps locked games, and still finishes each division first", () => {
    const setup = season([4, 4], 6);
    const locked: Game[] = [
      { night: "d1", slot: "a", place: "c0", home: "n1", away: "n2", locked: true },
      { night: "d0", slot: "b", place: "c1", home: "s3", away: "s1", locked: true },
      { night: "d4", slot: "a", place: "c1", home: "s3", away: "n1", locked: true },
    ];
    const games = make(setup, first, locked);
    for (const g of locked) expect(games).toContainEqual(g);
    expect(finished(games, [4, 4])).toBe(2);
    expect(games.filter((g) => crosses(g) && night(g) < 2)).toEqual([]);
  });

  it("fits a season whose nights can't hold every team", () => {
    const setup = season([4, 4], 8, 2);
    const games = make(setup, first);
    noClash(setup, games);
    expect(games).toHaveLength(16);
    const done = finished(games, [4, 4]);
    expect(done).toBeLessThan(7);
    expect(games.filter((g) => crosses(g) && night(g) < done)).toEqual([]);
  });

  it("goes on from the games already played", () => {
    const setup = season([4, 4], 6);
    const before = make(setup, first).filter((g) => night(g) < 2);
    const played = before.map((g) => ({ ...g, locked: true, played: "Final" }));
    const later: Setup = { ...setup, underway: { today: setup.nights[1].date, ranked: setup.teams.map((t) => t.id) } };
    const games = make(later, first, played);
    expect(games).toHaveLength(24);
    for (const g of played) expect(games).toContainEqual(g);
    expect(finished(games, [4, 4])).toBe(2);
  });
});

it("still fills the rest when a team played twice on one night", () => {
  const setup = season([4, 4], 4);
  const twice: Game[] = [
    { night: "d0", slot: "a", place: "c0", home: "n1", away: "n2", locked: true, played: "Final" },
    { night: "d0", slot: "b", place: "c0", home: "n1", away: "n3", locked: true, played: "Final" },
  ];
  const games = make({ ...setup, underway: { today: setup.nights[0].date, ranked: setup.teams.map((t) => t.id) } }, own, twice);
  expect(games).toHaveLength(2 + 12);
  expect(games.filter(crosses)).toEqual([]);
});

it("leaves a night that's over alone when its games were all cancelled, and counts an exhibition as a meeting", () => {
  const setup = season([4, 4], 5);
  const off: Game = { night: "d0", slot: "a", place: "c0", home: "n1", away: "n2", locked: true, played: "Cancelled" };
  const later = { ...setup, underway: { today: setup.nights[0].date, ranked: setup.teams.map((t) => t.id) } };
  expect(make(later, own, [off]).filter((g) => night(g) === 0)).toEqual([off]);
  const friendly: Game = { night: "d0", slot: "a", place: "c0", home: "n1", away: "n2", locked: true, exhibition: true };
  expect(make(setup, { ...own, meetings: 1 }, [friendly])).toHaveLength(12);
});

it("improves without breaking either checkbox, and takes out games it no longer allows", () => {
  const setup = season([4, 4], 6);
  const start = make(setup, first);
  let last: Game[] = [];
  improve(setup, first, start, "low", (g) => g && (last = g));
  expect(last.filter((g) => crosses(g) && night(g) < finished(last, [4, 4]))).toEqual([]);
  improve(setup, own, start, "low", (g) => g && (last = g));
  expect(last.filter(crosses)).toEqual([]);
  noClash(setup, last);
});

it("schedules mixed divisions exactly as a season without any", () => {
  const setup = season([4, 4], 6);
  expect(make(setup, { ...own, cross: "mixed" })).toEqual(make({ ...setup, divisions: null }, own));
});

it("matches Swiss games by place, in the division, against the other, or overall", () => {
  const setup = season([4, 4], 5);
  const played = make(season([4, 4], 3), own).map((g) => ({ ...g, locked: true, played: "Final" }));
  const tables = [
    ["n1", "n2", "n3", "n4"],
    ["s1", "s2", "s3", "s4"],
  ];
  const later: Setup = {
    ...setup,
    underway: { today: setup.nights[2].date, ranked: tables[0].flatMap((t, i) => [t, tables[1][i]]), tables },
  };
  const next = (swissVs?: Settings["swissVs"]) => make(later, { ...own, swiss: 1, swissVs }, played).filter((g) => night(g) === 3);
  expect(next().filter(crosses)).toEqual([]);
  expect(next()).toHaveLength(4);
  expect(
    next("other")
      .map((g) => [g.home, g.away].sort().join())
      .sort(),
  ).toEqual(["n1,s1", "n2,s2", "n3,s3", "n4,s4"]);
  expect(next("anyone")).toHaveLength(4);
});

it("says when there's no room for games between divisions, and who finishes early", () => {
  const notes = (sizes: number[], weeks: number) => {
    const setup = season(sizes, weeks);
    return divisionNotes(setup, planSeason(setup, first));
  };
  expect(notes([8, 8], 7)).toEqual(["No room for cross-division games: finishing each division takes all 7 weeks."]);
  expect(notes([8, 8], 5)[0]).toContain("takes 7 weeks, and the season has 5");
  expect(notes([4, 4], 7)).toEqual([]);
  expect(notes([4, 6], 7)[0]).toContain("North has fewer teams");
  const setup = season([4, 4], 7);
  expect(meetingsLine(planSeason(setup, first))).toBe(
    "7 weeks: 3 for each division to play itself once, then 4 with cross-division games.",
  );
  expect(meetingsLine(planSeason(setup, { ...own, meetings: 1 }))).toBe("Each pair in a division plays once.");
  // Two nights a week, but one game a week each: a division of 8 needs 7 weeks
  const twice = season([2, 8], 12);
  twice.nights.forEach(
    (n, i) => (n.date = new Date(Date.UTC(2027, 0, 5 + 7 * Math.floor(i / 2) + 2 * (i % 2))).toISOString().slice(0, 10)),
  );
  expect(planSeason(twice, { ...own, meetings: 1, perWeek: 1 }).problems).toHaveLength(1);
  setup.divisions!.of.set("n1", null);
  expect(planSeason(setup, own).problems).toEqual([{ text: "Put every team in a division first.", page: "teams" }]);
});

it("reads the division settings, and nothing odd", () => {
  expect(readSettings({ cross: "first", swissVs: "other" })).toMatchObject({ cross: "first", swissVs: "other" });
  expect(Object.keys(readSettings({ cross: "x", swissVs: 1 }))).toEqual(Object.keys(DEFAULT_SETTINGS));
});

describe("nights that can't hold a full round", () => {
  // Tuesdays have 2 times at 2 venues, Thursdays one game (demo finding 11, Dec 26)
  const lopsided = (weeks: number) => {
    const setup = season([4, 3], weeks, 4);
    const nights = setup.nights.flatMap((n, i) => [
      n,
      {
        ...n,
        dayId: `d${i}.5`,
        date: new Date(Date.UTC(2027, 0, 7 + 7 * i)).toISOString().slice(0, 10),
        slots: n.slots.slice(0, 1),
        places: n.places.slice(0, 1),
      },
    ]);
    return { ...setup, nights };
  };
  it.each([1, 2])("plays each pair exactly %d times, however long it looks for better", (meetings) => {
    const setup = lopsided(6);
    let games: Game[] = [];
    generate(setup, { ...own, meetings }, [], "low", (g) => g && (games = g), { now: () => performance.now(), ms: 4000 });
    noClash(setup, games);
    expect([...pairs(games)].map(([k, l]) => `${k} ${l.length}`).sort()).toEqual(
      ["n1,n2", "n1,n3", "n1,n4", "n2,n3", "n2,n4", "n3,n4", "s1,s2", "s1,s3", "s2,s3"].map((k) => `${k} ${meetings}`),
    );
  });
  it("Improve puts back a pair count that's off", () => {
    const setup = lopsided(6);
    const settings = { ...own, meetings: 2 };
    const games = make(setup, settings);
    // A South pair takes a North pair's game, on a night when neither South team plays
    const at = games.findIndex((g) => {
      const on = games.filter((x) => x.night === g.night).flatMap((x) => [x.home, x.away]);
      return g.home[0] === "n" && ["s1", "s2", "s3"].filter((t) => !on.includes(t)).length >= 2;
    });
    const busy = games.filter((x) => x.night === games[at].night).flatMap((x) => [x.home, x.away]);
    const [home, away] = ["s1", "s2", "s3"].filter((t) => !busy.includes(t));
    let out = games.map((g, i) => (i === at ? { ...g, home, away } : g));
    expect(new Set([...pairs(out).values()].map((l) => l.length))).not.toEqual(new Set([2]));
    improve(setup, settings, out, "low", (g) => g && (out = g));
    expect(new Set([...pairs(out).values()].map((l) => l.length))).toEqual(new Set([2]));
  });
});
