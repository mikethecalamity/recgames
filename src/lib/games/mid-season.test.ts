import { describe, expect, it } from "vitest";
import { addDays } from "./dates";
import { checkGames, DEFAULT_SETTINGS, generate, improve, nextGame, type Game, type Settings, type Setup } from "./season-build";
import { pairKey } from "./slotting";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
/** Weekly nights with 2 times and `courts` places; today is the night before number `over` */
const season = (n: number, nights: number, over: number, courts = 2): Setup => ({
  teams: ids(n).map((id) => ({ id, name: `Otter ${id}`, division: null })),
  hasDivisions: false,
  nights: Array.from({ length: nights }, (_, i) => ({
    dayId: `d${i}`,
    date: addDays("2027-01-05", 7 * i),
    slots: ["18:00", "19:00"].map((time, s) => ({ id: `s${s}`, time })),
    places: Array.from({ length: courts }, (_, c) => ({ key: `c${c}`, courtId: `c${c}`, label: `RP Court ${c + 1}` })),
  })),
  apart: [],
  requests: [],
  underway: { today: addDays("2027-01-05", 7 * over - 1), ranked: ids(n) },
});
const settings: Settings = { ...DEFAULT_SETTINGS, effort: "low" };
const make = (setup: Setup, kept: Game[], over: Partial<Settings> = {}) => {
  let out: Game[] = [];
  generate(setup, { ...settings, ...over }, kept, "low", (g) => g && (out = g));
  return out;
};
const played = (games: Game[]) => games.map((g, i): Game => ({ ...g, id: `m${i}`, locked: true, played: "Final" }));
const on = (games: Game[], night: number) => games.filter((g) => g.night === `d${night}`);
const pairs = (games: Game[]) => games.map((g) => pairKey(g.home, g.away));
/** Every team once a night, no spot used twice, and the played games untouched */
const sound = (setup: Setup, games: Game[], kept: Game[]) => {
  expect(() => checkGames(setup, games)).not.toThrow();
  for (const g of kept) expect(games).toContainEqual(g);
};

describe("a season under way", () => {
  // The start of a season, as the generator would have made it
  const whole = season(8, 12, 0);
  const full = make({ ...whole, underway: undefined }, []);

  it("fills the nights left with the full search, around the played ones", () => {
    const setup = season(8, 12, 5);
    const kept = played([0, 1, 2, 3, 4].flatMap((n) => on(full, n)));
    const games = make(setup, kept);
    sound(setup, games, kept);
    expect(games).toHaveLength(48);
    // Everyone meets once in the first 7 weeks and nobody more than twice over 12
    expect(new Set(pairs(games.filter((g) => Number(g.night.slice(1)) < 7))).size).toBe(28);
    const met = Map.groupBy(pairs(games), (k) => k);
    expect([...met.values()].every((l) => l.length <= 2)).toBe(true);
  });

  it("works around rematches and gaps, and adds nothing to nights that are over", () => {
    const setup = season(8, 7, 3);
    // The same pair twice, one night half empty, one game called off
    const kept = played([
      { night: "d0", slot: "s0", place: "c0", home: "t0", away: "t1" },
      { night: "d1", slot: "s0", place: "c0", home: "t0", away: "t1" },
      { night: "d1", slot: "s0", place: "c1", home: "t2", away: "t3" },
    ]);
    kept.push({ ...kept[0], id: "off", slot: "s1", home: "t4", away: "t5", played: "Cancelled" });
    const games = make(setup, kept);
    sound(setup, games, kept);
    expect(games).toHaveLength(4 + 4 * 4);
    expect([0, 1, 2].map((n) => on(games, n).length)).toEqual([2, 2, 0]);
    const added = pairs(games.filter((g) => !g.played));
    expect(new Set(added).size).toBe(16);
    expect(added).not.toContain(pairKey("t0", "t1"));
  });

  it("matches teams by the standings for the nights asked, with no rematch while someone is unplayed", () => {
    const setup = season(8, 14, 3);
    const kept = played([0, 1, 2].flatMap((n) => on(full, n)));
    const games = make(setup, kept, { swiss: 1 });
    sound(setup, games, kept);
    expect(games).toHaveLength(16);
    const before = new Set(pairs(kept));
    const next = on(games, 3);
    for (const k of pairs(next)) expect(before.has(k)).toBe(false);
    // The closest matching there is, by trying them all
    const far = (list: [string, string][]) => list.reduce((s, [a, b]) => s + (Number(a.slice(1)) - Number(b.slice(1))) ** 2, 0);
    const all = (left: string[]): [string, string][][] =>
      left.length
        ? left
            .slice(1)
            .flatMap((b) =>
              before.has(pairKey(left[0], b))
                ? []
                : all(left.filter((t) => t !== left[0] && t !== b)).map((r): [string, string][] => [[left[0], b], ...r]),
            )
        : [[]];
    expect(far(next.map((g) => [g.home, g.away]))).toBe(Math.min(...all(ids(8)).map(far)));
  });

  it("gives every team its turn when there's an odd number", () => {
    const setup = season(7, 8, 1);
    const kept = played([
      { night: "d0", slot: "s0", place: "c0", home: "t0", away: "t1" },
      { night: "d0", slot: "s0", place: "c1", home: "t2", away: "t3" },
      { night: "d0", slot: "s1", place: "c0", home: "t4", away: "t5" },
    ]);
    const games = make(setup, kept, { swiss: 0 });
    sound(setup, games, kept);
    const count = ids(7).map((t) => games.filter((g) => g.home === t || g.away === t).length);
    expect(Math.max(...count) - Math.min(...count)).toBeLessThanOrEqual(1);
  });

  it("improves only what's left, and keeps Swiss matchups", () => {
    const setup = season(8, 14, 3);
    const kept = played([0, 1, 2].flatMap((n) => on(full, n)));
    const games = make(setup, kept, { swiss: 2 });
    let out: Game[] = [];
    expect(improve(setup, { ...settings, swiss: 2 }, games, "low", (g) => g && (out = g))).toBe("timesOnly");
    sound(setup, out, kept);
    const sorted = (list: Game[]) => pairs(list).sort();
    for (const n of [3, 4]) expect(sorted(on(out, n))).toEqual(sorted(on(games, n)));
  });

  it("keeps a played game whose time is gone, and never takes the browser's word for one", () => {
    const setup = season(8, 7, 1);
    const [moved] = played([{ night: "d0", slot: "", place: "", home: "t0", away: "t1" }]);
    const games = make(setup, [moved]);
    expect(games).toContainEqual(moved);
    const sent = games.map((g) => (g.id === moved.id ? { ...g, home: "t7", night: "d5" } : g));
    expect(checkGames(setup, sent, [moved]).some((g) => g.id === moved.id)).toBe(false);
  });

  it("keeps to divisions, by the standings or not", () => {
    const setup = season(8, 7, 1);
    setup.hasDivisions = true;
    setup.teams = setup.teams.map((t, i) => ({ ...t, division: i % 2 ? "b" : "a" }));
    const kept = played([
      { night: "d0", slot: "s0", place: "c0", home: "t0", away: "t2" },
      { night: "d0", slot: "s1", place: "c0", home: "t1", away: "t3" },
    ]);
    for (const swiss of [null, 0]) {
      const games = make(setup, kept, { swiss });
      sound(setup, games, kept);
      expect(games).toHaveLength(2 + 6 * 4);
      // Each division has 6 pairs, so by the end nobody has met anyone much more than anyone else
      const met = [...Map.groupBy(pairs(games), (k) => k).values()].map((l) => l.length);
      expect(met).toHaveLength(12);
      expect(Math.max(...met) - Math.min(...met)).toBeLessThanOrEqual(1);
    }
  });

  it("adds a game by hand only on a night still to come", () => {
    expect(nextGame(season(8, 7, 3), [])?.night).toBe("d3");
    expect(nextGame(season(8, 7, 7), [])).toBeNull();
  });

  it("says so when no nights are left", () => {
    expect(() => make(season(8, 7, 7), played(on(full, 0)))).toThrow("no game nights left");
  });
});
