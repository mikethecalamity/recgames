// Fixed seeds, recorded before calendar weeks came in: a season with one game day a week must still get the same schedule.
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { addDays } from "./dates";
import { DEFAULT_SETTINGS, generate, improve, type Game, type Setup } from "./season-build";
import { solveSeason, type SolverInput } from "./season-solver";

const hash = (x: unknown) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 12);
const ids = (n: number) => Array.from({ length: n }, (_, i) => `Otter ${i + 1}`);
const solved = (input: Partial<SolverInput> & { teams: string[] }) =>
  solveSeason({ weeks: 7, slots: 2, courts: 2, seed: 5, movesPerRule: 200, ...input }).games;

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

it("builds and improves a one-night-a-week season as before", () => {
  const setup: Setup = {
    teams: ids(8).map((name) => ({ id: name, name, division: null })),
    hasDivisions: false,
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
      "df0821863806",
      "df0821863806",
    ]
  `);
});
