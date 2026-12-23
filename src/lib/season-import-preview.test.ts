import { describe, expect, it } from "vitest";
import { sportOf } from "./games/sports";
import { planImport, type Answers, type KnownVenue } from "./season-import";
import { importView } from "./season-import-preview";

const TEAMS = ["Net Gains", "Spike Lee", "Sand Crabs", "Block Party"];
const FINALS = {
  key: "finals",
  name: "Finals",
  kind: "single",
  size: 4,
  thirdPlace: false,
  reset: false,
  seeds: [1, 2, 3, 4].map((seed) => ({ kind: "seed", seed })),
  format: { all: { kind: "best_of", sets: 3 } },
  schedule: { dates: [], startTime: "18:30", minutesPerSet: 15 },
};
const date = (week: number) => new Date(Date.UTC(2026, 0, 6 + week * 7)).toISOString().slice(0, 10);
const sweep = "25-20,25-18,";
/** Three weeks, the team listed first in TEAMS always winning */
const regular = [
  [0, 1, 2, 3],
  [0, 2, 1, 3],
  [0, 3, 1, 2],
].flatMap(([a, b, c, d], w) => [
  `${date(w)},18:30,Court 1,Match,${TEAMS[a]},${TEAMS[b]},${sweep}`,
  `${date(w)},18:30,Court 2,Match,${TEAMS[c]},${TEAMS[d]},${sweep}`,
]);
const playoff = (week: number, time: string, a: number, b: number) =>
  `${date(week)},${time},Court 1,Finals,${TEAMS[a]},${TEAMS[b]},${sweep}`;
const bracket = [playoff(3, "18:30", 0, 3), playoff(3, "19:30", 1, 2), playoff(4, "18:30", 0, 1)];

function view(rows: string[], answers: Answers = {}, venues: KnownVenue[] = []) {
  const plan = planImport({
    scheduleCsv: ["Date,Time,Court,Type,Home,Away,Set 1,Set 2,Set 3", ...rows].join("\n"),
    teamsCsv: "",
    answers: { venueName: "Northside Gym", ...answers },
    sport: sportOf("volleyball"),
    leagueFormat: { kind: "best_of", sets: 3 },
    venues,
    players: [],
    playoffs: [FINALS],
  });
  expect(plan.errors).toEqual([]);
  return importView(plan, sportOf("volleyball"));
}
const types = (v: ReturnType<typeof view>) => v.flags.map((f) => f.type);

describe("the import's preview", () => {
  it("shows the schedule and the bracket as they'd be saved, with nothing to flag", () => {
    const v = view([...regular, ...bracket]);
    expect(v.flags).toEqual([]);
    expect(v.games).toHaveLength(6);
    expect(v.setup.nights.map((n) => n.dayId)).toEqual([date(0), date(1), date(2)]);
    expect(v.games[0]).toMatchObject({ night: date(0), slot: "18:30", home: "Net Gains", away: "Spike Lee" });
    expect(v.setup.nights[0].places.map((p) => p.label)).toEqual(["Northside Gym Court 1", "Northside Gym Court 2"]);
    expect(v.results[0]).toBe("25-20, 25-18");
    const final = v.brackets[0].games.find((g) => g.round === 2)!;
    expect(final.home).toMatchObject({ label: "Net Gains", score: 2, won: true, champion: true });
    expect(final.away).toMatchObject({ label: "Spike Lee", score: 0, lost: true });
  });

  it("uses a venue's nickname", () => {
    const rp = { id: "v", name: "Riverside Park", nickname: "RP", courts: ["Court 1", "Court 2"].map((name) => ({ id: name, name })) };
    const v = view(regular, { venues: { "": "v" } }, [rp]);
    expect(v.setup.nights[0].places.map((p) => p.label)).toEqual(["RP Court 1", "RP Court 2"]);
  });

  it("draws what's known of an unfinished bracket", () => {
    const v = view([...regular, bracket[0]]);
    const final = v.brackets[0].games.find((g) => g.round === 2)!;
    expect([final.home.label, final.away.pending]).toEqual(["Net Gains", true]);
    expect(v.flags).toMatchObject([{ type: "bracket", text: "Finals has no champion: the file doesn't show its deciding game." }]);
  });

  it("flags clashes, a short week and rematches in a row", () => {
    const rows = [
      ...regular.slice(0, 2),
      `${date(1)},18:30,Court 1,Match,Net Gains,Spike Lee,${sweep}`,
      `${date(1)},18:30,Court 1,Match,Sand Crabs,Block Party,${sweep}`,
      `${date(2)},18:30,Court 1,Match,Net Gains,Block Party,${sweep}`,
    ];
    const v = view(rows);
    expect(v.flags[0]).toMatchObject({ level: "error", type: "court_double_booked" });
    expect(v.flags[0].text).toContain("Net Gains vs Spike Lee, Sand Crabs vs Block Party");
    expect(types(v).filter((t) => t === "back_to_back_rematch")).toHaveLength(2);
    expect(types(v)).toContain("short_week");
  });

  it("flags a team with far fewer games, not a season that doesn't divide evenly", () => {
    const rows = Array.from(
      { length: 6 },
      (_, w) => `${date(w)},18:30,Court 1,Match,Net Gains,${w % 2 ? "Spike Lee" : "Sand Crabs"},${sweep}`,
    );
    const v = view([...rows, `${date(0)},19:30,Court 1,Match,Spike Lee,Block Party,${sweep}`]);
    expect(v.flags.find((f) => f.type === "few_games")?.text).toBe("Block Party has 1 game; most teams have 4.");
    expect(types(view(regular.slice(0, 4)))).not.toContain("few_games");
  });

  it("says why a playoff game is left out: a team that had lost playing on", () => {
    const v = view([...regular, bracket[0], bracket[1], playoff(4, "18:30", 0, 3)], { brackets: { "fit:finals": "skip" } });
    expect(v.flags.filter((f) => f.type === "left_out")).toHaveLength(3);
    const open = view([...regular, bracket[0], bracket[1], playoff(4, "18:30", 0, 3)]);
    expect(open.flags.find((f) => f.type === "playoff_misfit")).toMatchObject({ level: "error" });
  });

  it("flags a score that can't happen", () => {
    const v = view([...regular.slice(0, 5), `${date(2)},18:30,Court 2,Match,Spike Lee,Sand Crabs,31-20,25-18,`]);
    expect(v.flags.filter((f) => f.type === "score")).toMatchObject([{ level: "error" }]);
  });
});
