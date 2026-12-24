/** The examples in docs/season-import.md really import. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { sportOf } from "./games/sports";
import { importView } from "./season-import-preview";
import { importPayload, planImport } from "./season-import";

const csv = [...readFileSync("docs/season-import.md", "utf8").matchAll(/```csv\n([\s\S]*?)```/g)].map((m) => m[1]);
const [season, oneScore, upcoming, teams, divided, brackets] = csv;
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
it("a teams file with divisions puts each team in its own", () => {
  const p = plan(season, divided);
  expect(p.errors).toEqual([]);
  expect(p.ready).toBe(true);
  expect(importPayload(p, "Fall", "fall").teams.map((t) => `${t.name}: ${t.division}`)).toEqual([
    "Net Gains: North",
    "Spike Lee: North",
    "Sand Crabs: South",
    "Block Party: South",
  ]);
});
it("an exhibition is imported, but doesn't move the standings, the seeds or the format", () => {
  // Last place beats first by a mile, in one short set, and another is never played
  const extra =
    "2026-09-01,7:00 PM,Riverside Park Court 1,Exhibition,Block Party,Net Gains,Final,25-0,,\n" +
    "2026-09-01,8:00 PM,Riverside Park Court 1,friendly match,Spike Lee,Sand Crabs,Scheduled,,,\n";
  const p = plan(season.trimEnd() + "\n" + extra, teams);
  expect(p.errors).toEqual([]);
  expect(p.ready).toBe(true);
  expect(p.format).toEqual({ kind: "fixed", sets: 3 });
  expect(p.playoffs.standings).toEqual(["Net Gains", "Spike Lee", "Sand Crabs", "Block Party"]);
  expect(p.playoffs.summary.map((b) => b.champion)).toEqual(["Net Gains"]);
  const sent = importPayload(p, "Fall", "fall").games.filter((g) => g.exhibition);
  expect(sent).toMatchObject([{ home: "Block Party", sets_played: 1 }, { home: "Spike Lee" }]);
  expect(importView(p, sportOf("volleyball")).results.slice(0, 2)).toEqual(["Exhibition · 25-0", "Exhibition"]);
});
it("the other examples read cleanly", () => {
  expect(plan(oneScore, "", "basketball")).toMatchObject({ errors: [], ready: true });
  expect(plan(upcoming)).toMatchObject({ errors: [], ready: true });
  // Playoff rows alone aren't a season; that's the only complaint
  expect(plan(brackets).errors.map((e) => e.message)).toEqual(["There are no regular-season games in the file."]);
});
