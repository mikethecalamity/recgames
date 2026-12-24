import { expect, it } from "vitest";
import { buildBrackets, resolveBrackets } from "./games/brackets";
import { toBracketDefs, type PlayoffConfig } from "./games/playoffs";
import { sportOf } from "./games/sports";
import { importPayload, planImport } from "./season-import";

// Strongest first in each. South's teams beat North's in the cross-division games
const NORTH = ["Net Gains", "Spike Lee", "Dig Deep", "Aces High"];
const SOUTH = ["Sand Crabs", "Block Party", "Set Point", "Volley Llamas"];
const teamsCsv = ["Team,Division", ...NORTH.map((t) => `${t},North`), ...SOUTH.map((t) => `${t},South`)].join("\n");
const setup: PlayoffConfig = [
  {
    key: "finals",
    name: "Finals",
    kind: "single",
    size: 4,
    thirdPlace: false,
    reset: false,
    seeds: [1, 2, 3, 4].map((seed) => ({ kind: "seed", seed })),
    format: { all: { kind: "fixed", sets: 1 } },
    schedule: { dates: [], startTime: "18:30", minutesPerSet: 30 },
  },
];

let day = 0;
const row = (type: string, home: string, away: string, score: string) =>
  `${new Date(Date.UTC(2026, 0, ++day)).toISOString().slice(0, 10)},7:00 PM,Riverside Park Court 1,${type},${home},${away},Final,${score}`;
const regular = [NORTH, SOUTH].flatMap((d) => d.flatMap((a, i) => d.slice(i + 1).map((b) => row("Match", a, b, "25-10"))));
const plan = (playoffs: string[], config: unknown = setup) =>
  planImport({
    scheduleCsv: ["Date,Time,Venue,Type,Home,Away,Status,Set 1", ...regular, ...playoffs].join("\n"),
    teamsCsv,
    answers: { year: 2026 },
    sport: sportOf("volleyball"),
    leagueFormat: { kind: "fixed", sets: 1 },
    venues: [{ id: "v1", name: "Riverside Park", courts: [{ id: "c1", name: "Court 1" }] }],
    players: [],
    playoffs: config,
    today: "2026-12-23",
  });
const seated = (p: ReturnType<typeof plan>) =>
  Object.fromEntries(p.playoffs.save!.matches.map((m) => [m.key, [m.home_source, m.away_source]]));

it("seeds a shared playoff from the division standings, and keeps it as the season's own setup", () => {
  day = 0;
  const games = [
    row("Finals", "Net Gains", "Block Party", "25-20"),
    row("Finals", "Spike Lee", "Sand Crabs", "20-25"),
    row("Finals", "Net Gains", "Sand Crabs", "25-20"),
  ];
  const p = plan(games);
  expect(p.errors).toEqual([]);
  expect(p.playoffs.questions).toEqual([]);
  expect(p.playoffs.leftOut).toEqual([]);
  expect(p.playoffs.summary).toMatchObject([{ name: "Finals", champion: "Net Gains" }]);
  expect(p.playoffs.standings.slice(0, 4)).toEqual(["Net Gains", "Sand Crabs", "Spike Lee", "Block Party"]);
  expect(seated(p)["finals:W1-1"]).toEqual([
    { kind: "seed", seed: 1, division: 0 },
    { kind: "seed", seed: 2, division: 1 },
  ]);
  // What's kept builds the same games
  const again = buildBrackets(toBracketDefs(p.playoffs.own!));
  expect(again.map((m) => m.key)).toEqual(p.playoffs.save!.matches.map((m) => m.key));
  expect(resolveBrackets(again, [], new Map()).size).toBe(3);
  expect(importPayload(p, "Fall", "fall").own_playoffs).toEqual(p.playoffs.own);
  expect(importPayload(p, "Fall", "fall").teams.map((t) => t.division)).toContain("South");
});

it("gives each division its own bracket when none of the playoff games cross", () => {
  day = 0;
  const each = (d: string[]) => [
    row("Semifinals", d[0], d[3], "25-20"),
    row("Semifinals", d[1], d[2], "25-20"),
    row("Finals", d[0], d[1], "25-20"),
  ];
  const p = plan([...each(NORTH), ...each(SOUTH)]);
  expect(p.playoffs.questions).toEqual([]);
  expect(p.playoffs.leftOut).toEqual([]);
  expect(importPayload(p, "Fall", "fall")).not.toHaveProperty("own_playoffs");
  expect(p.playoffs.summary.map((b) => [b.name, b.champion, b.games.length])).toEqual([
    ["North · Finals", "Net Gains", 3],
    ["South · Finals", "Sand Crabs", 3],
  ]);
});
