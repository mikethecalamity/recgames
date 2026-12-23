/** The examples in docs/season-import.md really import. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sportOf } from "./games/sports";
import { planImport } from "./season-import";

const csv = [...readFileSync("docs/season-import.md", "utf8").matchAll(/```csv\n([\s\S]*?)```/g)].map((m) => m[1]);
const [season, oneScore, upcoming, teams, brackets] = csv;
const seeds = [1, 2, 3, 4].map((seed) => ({ kind: "seed", seed }));
const bracket = (key: string, name: string) => ({
  key,
  name,
  kind: "single",
  size: 4,
  seeds,
  thirdPlace: false,
  reset: false,
  format: { all: { kind: "best_of", sets: 3 } },
  schedule: { dates: [], startTime: "19:00", minutesPerSet: 15 },
});
const court = (n: number) => ({ id: `c${n}`, name: `Court ${n}` });
const plan = (scheduleCsv: string, teamsCsv = "", sport = "volleyball") =>
  planImport({
    scheduleCsv,
    teamsCsv,
    answers: {},
    sport: sportOf(sport),
    leagueFormat: { kind: "fixed", sets: 3 },
    venues: [
      { id: "v1", name: "Riverside Park", nickname: "RP", courts: [court(1), court(2)] },
      { id: "v2", name: "Hilltop Gym", courts: [court(3), court(1)] },
    ],
    players: [],
    playoffs: [bracket("finals", "Finals")],
    today: "2026-12-23",
  });

it("the full example is ready to import with nothing to ask, playoffs included", () => {
  const p = plan(season, teams);
  expect(p.errors).toEqual([]);
  expect(p.warnings).toEqual([]);
  expect(p.ready).toBe(true);
  expect(p.playoffs.leftOut).toEqual([]);
  expect(p.playoffs.standings).toEqual(["Net Gains", "Spike Lee", "Sand Crabs", "Block Party"]);
  expect(p.playoffs.summary.map((b) => [b.name, b.champion, b.games.length])).toEqual([["Finals", "Net Gains", 3]]);
  expect(plan(season.replaceAll("Riverside Park", "RP"), teams).courts.map((c) => c.id)).toEqual(["c1", "c2"]);
});
it("the other examples read cleanly", () => {
  expect(plan(oneScore, "", "basketball")).toMatchObject({ errors: [], ready: true });
  expect(plan(upcoming)).toMatchObject({ errors: [], ready: true });
  // Playoff rows alone aren't a season; that's the only complaint
  expect(plan(brackets).errors.map((e) => e.message)).toEqual(["There are no regular-season games in the file."]);
});
