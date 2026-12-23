import { expect, it } from "vitest";
import { addDays } from "./dates";
import { DEFAULT_SETTINGS, generate, improve, type Game, type Setup } from "./season-build";
import { solveSeason, type SolvedGame, type SolverInput } from "./season-solver";

const T = (i: number) => `Otter ${i}`;
const teams = Array.from({ length: 8 }, (_, i) => T(i));
const game = (week: number, slot: number, court: number, home: number, away: number): SolvedGame => ({
  week,
  slot,
  court,
  home: T(home),
  away: T(away),
});
/** Week 1, and the last week turned around */
const locked = [
  ...[game(0, 0, 0, 0, 1), game(0, 0, 1, 2, 3), game(0, 1, 0, 4, 5), game(0, 1, 1, 6, 7)],
  ...[game(13, 0, 0, 7, 6), game(13, 0, 1, 5, 4), game(13, 1, 0, 3, 2), game(13, 1, 1, 1, 0)],
];

/** Counted straight from the games, sharing nothing with the solver. */
function count(games: SolvedGame[], weeks: number) {
  const out = { doubled: 0, uneven: 0, timeRuns: 0, courtRuns: 0, timeRepeats: 0, courtRepeats: 0, closest: weeks, beforeRematch: 0 };
  expect(new Set(games.map((g) => `${g.week} ${g.slot} ${g.court}`)).size).toBe(games.length);
  for (const t of teams) {
    const mine = Array.from({ length: weeks }, (_, w) => games.filter((g) => g.week === w && (g.home === t || g.away === t)));
    out.doubled += mine.filter((g) => g.length !== 1).length;
    const row = mine.map((g) => g[0]);
    for (const half of [row.filter((g) => g.slot === 0), row.filter((g) => g.court === 0), row.filter((g) => g.home === t)])
      if (half.length !== weeks / 2) out.uneven++;
    for (let w = 1; w < weeks; w++) {
      if (row[w].slot === row[w - 1].slot) out.timeRepeats++;
      if (row[w].court === row[w - 1].court) out.courtRepeats++;
      if (w > 1 && row[w].slot === row[w - 1].slot && row[w].slot === row[w - 2].slot) out.timeRuns++;
      if (w > 1 && row[w].court === row[w - 1].court && row[w].court === row[w - 2].court) out.courtRuns++;
    }
    const opponents = row.map((g) => (g.home === t ? g.away : g.home));
    opponents.forEach((o, w) => {
      const next = opponents.indexOf(o, w + 1);
      if (next > 0) out.closest = Math.min(out.closest, next - w);
    });
    if (new Set(opponents.slice(0, 7)).size !== 7) out.beforeRematch++;
  }
  return out;
}
const solve = (input: Partial<SolverInput>) => solveSeason({ teams, weeks: 14, slots: 2, courts: 2, effort: "low", ...input });
const clean = { doubled: 0, uneven: 0, timeRuns: 0, courtRuns: 0, beforeRematch: 0 };

it("finds the best season there is around locked first and last weeks", () => {
  const keepApart: [string, string][] = [[T(1), T(4)]];
  const best = solve({ locked, keepApart });
  expect(best.proven).toBe(true);
  expect(count(best.games, 14)).toEqual({ ...clean, timeRepeats: 26, courtRepeats: 34, closest: expect.any(Number) });
  expect(count(best.games, 14).closest).toBeGreaterThanOrEqual(3);
  for (const g of locked) expect(best.games).toContainEqual(g);
  for (const g of best.games.filter((x) => [x.home, x.away].includes(T(1)))) {
    const other = best.games.find((x) => x.week === g.week && x !== g && [x.home, x.away].includes(T(4)));
    if (other) expect(other.slot).not.toBe(g.slot);
  }
  // A separate solver (CP-SAT) found the same: rematches in back-to-back weeks allow 20 and 28
  expect(count(solve({ locked, keepApart, gap: 1 }).games, 14)).toMatchObject({ ...clean, timeRepeats: 20, courtRepeats: 28 });
});

it.each([14, 12, 10])("meets every rule over %i weeks with nothing locked", (weeks) => {
  const r = solve({ weeks, seed: 3 });
  expect(count(r.games, weeks)).toMatchObject(clean);
  expect(r.proven).toBe(false);
});

it("shares the repeats evenly between teams, and leaves a schedule that already does", () => {
  const repeats = (games: SolvedGame[], at: "slot" | "court") =>
    teams
      .map((t) => games.filter((g) => g.home === t || g.away === t).sort((a, b) => a.week - b.week))
      .map((row) => row.filter((g, w) => w && g[at] === row[w - 1][at]).length);
  const keepApart: [string, string][] = [[T(1), T(4)]];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { games } = solve({ locked, keepApart, seed });
    const [time, court] = [repeats(games, "slot"), repeats(games, "court")];
    // 60 between 8 teams, and always an even number each around a turned-around last week: one team has 8 at best
    expect(Math.max(...time.map((n, t) => n + court[t]))).toBe(8);
    expect([time.sort(), court.sort()]).toEqual([
      [2, 2, 2, 4, 4, 4, 4, 4],
      [4, 4, 4, 4, 4, 4, 4, 6],
    ]);
    expect(solve({ locked, keepApart, current: games, seed: seed + 5 }).games).toEqual(games);
  }
});

it("finishes a season under way with no team at one time or court 3 weeks running", () => {
  const played = solve({ weeks: 12, seed: 3 }).games.filter((g) => g.week < 3);
  const rest = solve({ weeks: 12, locked: played, effort: "medium", seed: 2 });
  expect(count(rest.games, 12)).toMatchObject(clean);
  for (const g of played) expect(rest.games).toContainEqual(g);
});

it("stops at once when nothing can be better", () => {
  const setup: Setup = {
    teams: teams.map((name) => ({ id: name, name, division: null })),
    hasDivisions: false,
    nights: Array.from({ length: 14 }, (_, i) => ({
      dayId: `d${i}`,
      date: addDays("2026-03-02", 7 * i),
      slots: [
        { id: "0", time: "18:00" },
        { id: "1", time: "19:00" },
      ],
      places: ["0", "1"].map((key) => ({ key, courtId: key, label: `Court ${key}` })),
    })),
    apart: [[T(1), T(4)]],
    requests: [],
  };
  const locks = locked.map(
    (g): Game => ({
      ...{ night: `d${g.week}`, slot: String(g.slot), place: String(g.court), home: g.home, away: g.away },
      locked: true,
    }),
  );
  let games: Game[] = [];
  const time = { ms: 600_000, now: Date.now };
  expect(generate(setup, DEFAULT_SETTINGS, locks, "max", (g) => g && (games = g), time)).toBe("best");
  expect(improve(setup, DEFAULT_SETTINGS, games, "max", () => {}, 1, time)).toBe("best");
});
