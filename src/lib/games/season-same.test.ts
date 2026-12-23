// Fixed seeds, recorded before calendar weeks came in: a season with one game day a week must still get the same schedule.
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { addDays } from "./dates";
import { DEFAULT_SETTINGS, generate, improve, type Game, type Setup } from "./season-build";
import { solveSeason, type Rule, type SolverInput } from "./season-solver";

const hash = (x: unknown) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 12);
const ids = (n: number) => Array.from({ length: n }, (_, i) => `Otter ${i + 1}`);
// The order these were recorded with, from when repeats were on the list
const rules: Rule[] = [
  ...(["no_rematch_b2b", "bye_balance", "bye_b2b", "bye_requests", "bye_halves", "bye_spacing", "time_split", "court_split"] as const),
  ...(["keep_apart", "time_streaks", "time_b2b", "court_streaks", "court_b2b", "home_away", "dated_requests", "season_requests"] as const),
];
const solved = (input: Partial<SolverInput> & { teams: string[] }) =>
  solveSeason({ weeks: 7, slots: 2, courts: 2, seed: 5, movesPerRule: 200, rules, ...input }).games;

it("solves one-night-a-week seasons as before", () => {
  const full = solved({ teams: ids(8), weeks: 8, mirrorFinalWeek: true, requests: [{ team: "Otter 2", kind: "early" }] });
  expect({
    full: hash(full),
    improved: hash(solved({ teams: ids(8), weeks: 8, mirrorFinalWeek: true, current: full, seed: 9 })),
    bye: hash(solved({ teams: ids(7), keepApart: [["Otter 1", "Otter 2"]] })),
    partial: hash(solved({ teams: ids(12) })),
  }).toMatchInlineSnapshot(`
    {
      "bye": "5b03cdd604ae",
      "full": "3c32ed9ab4d1",
      "improved": "a74f8293f842",
      "partial": "91ea749e3d60",
    }
  `);
});

// Recorded again Dec 22, when the default rule order changed (home and away last), and Dec 23, when rules that can't matter in
// the season (byes and rematches here) stopped being passed on: another schedule, just as good by every rule
it("builds and improves a one-night-a-week season as before", () => {
  const setup: Setup = {
    teams: ids(8).map((name) => ({ id: name, name })),
    nights: Array.from({ length: 7 }, (_, i) => ({
      dayId: `d${i}`,
      date: addDays("2026-03-02", 7 * i),
      slots: [
        { id: "early", time: "18:00" },
        { id: "late", time: "19:00" },
      ],
      places: [1, 2].map((c) => ({ key: `c${c}`, courtId: `c${c}`, label: `Court ${c}` })),
    })),
    apart: [],
    requests: [],
  };
  let games: Game[] = [];
  const keep = (g: Game[] | null) => void (g && (games = g));
  generate(setup, DEFAULT_SETTINGS, [], "low", keep);
  const first = hash(games);
  improve(setup, DEFAULT_SETTINGS, games, "low", keep);
  expect([first, hash(games)]).toMatchInlineSnapshot(`
    [
      "8f20a6cac9c4",
      "8f20a6cac9c4",
    ]
  `);
});
