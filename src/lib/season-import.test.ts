import { describe, expect, it } from "vitest";
import { exampleScheduleCsv, EXAMPLE_TEAMS_CSV, parseScheduleCsv, readTime } from "./games/schedule-import";
import { sportOf } from "./games/sports";
import { closeName, importPayload, planImport, type Answers, type KnownVenue } from "./season-import";

const volleyball = sportOf("volleyball");
const plan = (scheduleCsv: string, over: { teamsCsv?: string; answers?: Answers; venues?: KnownVenue[] } = {}) =>
  planImport({
    scheduleCsv,
    teamsCsv: over.teamsCsv ?? "",
    answers: over.answers ?? {},
    sport: volleyball,
    leagueFormat: { kind: "fixed", sets: 3 },
    venues: over.venues ?? [],
    players: [],
  });
const HEAD = "Date,Time,Venue,Court,Team 1,Team 2,Status,Score\n";

describe("parseScheduleCsv", () => {
  it("reads the examples for both kinds of sport", () => {
    for (const scoring of ["sets", "score"] as const) {
      const r = parseScheduleCsv(exampleScheduleCsv(scoring), scoring);
      expect(r.errors).toEqual([]);
      expect(r.warnings).toEqual([]);
      expect(r.games.map((g) => g.status)).toEqual(["final", "final", "scheduled", "scheduled"]);
      expect(r.games[0]).toMatchObject({ date: "2027-01-05", time: "19:00" });
    }
  });

  it("reads set columns, other date and time formats, and forfeits", () => {
    const r = parseScheduleCsv(
      "Date,Time,Home,Away,Status,Forfeited by,Set 1 home,Set 1 away,Set 2 home,Set 2 away\n" +
        "Tue Dec 29,19:00,A,B,,,25,20,0,0\n" +
        "Jan 5,7pm,A,B,Forfeit,B,,,,\n",
      "sets",
      2026,
    );
    expect(r.errors).toEqual([]);
    expect(r.games[0]).toMatchObject({ date: "2026-12-29", sets: [{ home: 25, away: 20 }] });
    expect(r.games[1]).toMatchObject({ date: "2027-01-05", time: "19:00", status: "forfeit", forfeitWinner: "home" });
  });

  it("never guesses", () => {
    expect(readTime("7:00")).toBeNull();
    expect(readTime("07:00")).toBe("07:00");
    expect(readTime("12:00 AM")).toBe("00:00");
    const r = parseScheduleCsv(
      HEAD +
        "13/1/2027,7 PM,,,A,B,,\n2/30/2027,7 PM,,,A,B,,\n1/5/2027,7:00,,,A,B,,\nMon 1/5/2027,7 PM,,,A,B,,\n1/5/2027,7 PM,,,A,B,Forfeit,\n",
      "sets",
    );
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 6]);
    expect(parseScheduleCsv(HEAD + "Jan 5,7 PM,,,A,B,,\n", "sets").needsYear).toBe(true);
  });

  it("leaves playoff rows out with a warning, and catches a team in two games at once", () => {
    const r = parseScheduleCsv(
      "Date,Time,Home,Away,Type\n1/5/2027,7 PM,A,B,Regular\n1/5/2027,7 PM,C,A,\n2/2/2027,7 PM,1st seed,TBD,Playoffs\n",
      "sets",
    );
    expect(r.games).toHaveLength(2);
    expect(r.warnings[0]).toMatchObject({ line: 4 });
    expect(r.errors).toHaveLength(1);
  });
});

describe("planImport", () => {
  it("works out the season from the files", () => {
    const p = plan(exampleScheduleCsv("sets"), { teamsCsv: EXAMPLE_TEAMS_CSV });
    expect(p.ready).toBe(true);
    expect(p).toMatchObject({
      suggestedName: "Winter 2027",
      startsOn: "2027-01-05",
      endsOn: "2027-01-12",
      weekdays: [2],
      weeks: 2,
      format: { kind: "fixed", sets: 3 },
      slots: [{ weekday: null, times: ["19:00", "20:15"] }],
    });
    expect(p.newPlaces).toEqual(["Northside Gym", "Court 1 at Northside Gym"]);
    expect(importPayload(p, "Winter", "winter").games[0]).toMatchObject({ home: "Net Gains", court: p.courts[0].key });
  });

  it("asks about close team and venue names, and uses existing courts", () => {
    expect(closeName("The Net Gains", "Net Gain")).toBe(true);
    expect(closeName("Team 1", "Team 2")).toBe(false);
    const venues = [{ id: "v1", name: "Northside Gym", courts: [{ id: "c1", name: "1" }] }];
    const csv = HEAD + "1/5/2027,7 PM,Northside Gmy,Court 1,Net Gain,Spike Lee,,\n";
    const teamsCsv = "Team\nNet Gains\nSpike Lee\n";
    const asked = plan(csv, { teamsCsv, venues });
    expect(asked.ready).toBe(false);
    expect(asked.teamQuestions.map((q) => q.key)).toEqual(["net gain"]);
    expect(asked.venueQuestions[0].choice).toBeNull();
    const done = plan(csv, { teamsCsv, venues, answers: { teams: { "net gain": "Net Gains" }, venues: { "northside gmy": "v1" } } });
    expect(done.ready).toBe(true);
    expect(done.newPlaces).toEqual([]);
    expect(done.courts).toEqual([{ key: "c1", venue: "v1", id: "c1", name: "1" }]);
    expect(done.teams.map((t) => t.name)).toEqual(["Net Gains", "Spike Lee"]);
  });

  it("sees best of 3, rejects a match that doesn't finish, and gives a day its own times", () => {
    const best = plan(HEAD + '1/5/2027,7 PM,,,A,B,,"25-1, 25-2"\n1/7/2027,8 PM,,,A,B,,"25-1, 1-25, 25-3"\n');
    expect(best.format).toEqual({ kind: "best_of", sets: 3 });
    expect(best.slots.map((s) => s.weekday)).toEqual([null, 2, 4]);
    const short = plan(HEAD + '1/5/2027,7 PM,,,A,B,,"25-1, 1-25, 25-3"\n1/12/2027,7 PM,,,A,B,,25-1\n');
    expect(short.errors.map((e) => e.line)).toEqual([3]);
  });

  it("marks a skipped week", () => {
    const p = plan(HEAD + "1/5/2027,7 PM,,,A,B,,\n1/19/2027,7 PM,,,A,B,,\n");
    expect(p.weeks).toBe(2);
    expect(p.nights).toEqual([
      { plays_on: "2027-01-05", blackout: false },
      { plays_on: "2027-01-12", blackout: true },
      { plays_on: "2027-01-19", blackout: false },
    ]);
  });
});
