import { describe, expect, it } from "vitest";
import { exampleScheduleCsv, EXAMPLE_TEAMS_CSV, parseScheduleCsv, readTime } from "./games/schedule-import";
import { sportOf } from "./games/sports";
import { closeName, freeSlug, importPayload, matchCourt, planImport, type Answers, type KnownVenue } from "./season-import";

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
      const r = parseScheduleCsv(exampleScheduleCsv(scoring), sportOf(scoring === "sets" ? "volleyball" : "soccer"));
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
      volleyball,
      { year: 2026 },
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
      HEAD + "2/30/2027,7 PM,,,A,B,,\n2027-01-05,7:00,,,A,B,,\nMon 2027-01-05,7 PM,,,A,B,,\n2027-01-05,7 PM,,,A,B,Forfeit,\n",
      volleyball,
    );
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4, 5]);
    expect(parseScheduleCsv(HEAD + "Jan 5,7 PM,,,A,B,,\n", volleyball).needsYear).toBe(true);
  });

  it("keeps playoff rows apart, and catches a team in two games at once", () => {
    const r = parseScheduleCsv(
      "Date,Time,Home,Away,Type\n2027-01-05,7 PM,A,B,Regular\n2027-01-05,7 PM,C,A,\n2027-02-02,7 PM,1st seed,TBD,Playoffs\n2027-02-02,8 PM,A,B,Toilet Bowl\n",
      volleyball,
    );
    expect(r.games).toHaveLength(2);
    expect(r.playoffs.map((g) => g.bracket)).toEqual(["Toilet Bowl"]);
    expect(r.errors.map((e) => e.line)).toEqual([3]);
  });
});

/** Line numbers with an error, for one-row-per-problem files */
const bad = (rows: string, head = "Date,Time,Home,Away,Status,Winner,Score\n") =>
  parseScheduleCsv(head + rows, volleyball, { today: "2027-03-01" }).errors.map((e) => e.line);

describe("nothing the file contradicts is saved quietly", () => {
  it("rejects results that disagree with their status, winner or sport", () => {
    expect(
      bad(
        [
          "2027-01-05,7 PM,A,B,Scheduled,,25-20",
          "2027-01-06,7 PM,A,B,Home win (forfeit),Home,",
          "2027-01-07,7 PM,A,B,Home forfeit,Home,",
          "2027-01-08,7 PM,A,B,,,2-1",
          '2027-01-09,7 PM,A,B,Final,B,"25-20, 25-18"',
          "2027-01-10,7 PM,A,B,Home forfeit,B,",
        ].join("\n"),
      ),
    ).toEqual([2, 3, 4, 5, 6]);
  });

  it("never turns an unplayed 0-0 into a tie, and warns about the future and missing scores", () => {
    const r = parseScheduleCsv(
      "Date,Time,Home,Away,Home score,Away score\n2027-01-05,7 PM,A,B,,\n2027-04-06,7 PM,A,B,0,0\n2027-04-13,7 PM,A,B,2,1\n",
      sportOf("soccer"),
      { today: "2027-03-01" },
    );
    expect(r.games.map((g) => g.status)).toEqual(["scheduled", "scheduled", "final"]);
    expect(r.warnings.map((w) => w.message).join(" ")).toMatch(/0-0[^]*future[^]*1 past game/);
  });

  it("asks which way dates read unless one settles it", () => {
    const head = "Date,Time,Home,Away\n";
    expect(parseScheduleCsv(head + "05/01/2027,7 PM,A,B\n", volleyball).needsOrder).toBe("05/01/2027");
    expect(parseScheduleCsv(head + "05/01/2027,7 PM,A,B\n", volleyball, { dayFirst: true }).games[0].date).toBe("2027-01-05");
    const settled = parseScheduleCsv(head + "05/01/2027,7 PM,A,B\n19/01/2027,7 PM,A,B\n", volleyball);
    expect(settled.games.map((g) => g.date)).toEqual(["2027-01-05", "2027-01-19"]);
  });

  it("puts dates without a year into one run, wherever their rows are", () => {
    const dates = (rows: string[], year?: number) =>
      parseScheduleCsv("Date,Time,Home,Away\n" + rows.map((d) => `${d},7 PM,A,B`).join("\n"), volleyball, { year }).games.map(
        (g) => g.date,
      );
    expect(dates(["Jan 5", "Dec 29"], 2026)).toEqual(["2027-01-05", "2026-12-29"]);
    expect(dates(["Dec 15", "Jan 5", "Dec 8"], 2026)).toEqual(["2026-12-15", "2027-01-05", "2026-12-08"]);
    expect(dates(["2026-12-29", "Jan 5"])).toEqual(["2026-12-29", "2027-01-05"]);
    expect(dates(["Jan 5", "May 5", "Sep 5"], 2026)).toEqual([]);
  });

  it("reports the file's own line numbers past blank lines", () => {
    expect(bad("2027-01-05,7 PM,A,B,,,\n\n\n2027-01-12,soon,A,B,,,\n")).toEqual([5]);
  });

  it("won't leave a column of scores unread", () => {
    const r = parseScheduleCsv("Date,Time,Home,Away,Week,Pts\n2027-01-05,7 PM,A,B,1,25-20\n", volleyball);
    expect(r.errors[0].message).toMatch(/Pts.*looks like scores/);
  });

  it("keeps different court words apart, merges 1 with Court 1, and asks about close names and divisions", () => {
    const p = plan(HEAD + "2027-01-05,7 PM,Gym,Court 1,A,B,,\n2027-01-05,7 PM,Gym,Field 1,C,D,,\n2027-01-05,7 PM,Gym,1,E,F,,\n");
    expect(p.courts.map((c) => c.name)).toEqual(["Court 1", "Field 1"]);
    expect(p.warnings.some((w) => w.line === 4 && /Same court/.test(w.message))).toBe(true);
    const typo = plan(HEAD + "2027-01-05,7 PM,,,Net Gains,B,,\n2027-01-12,7 PM,,,Net Gains,C,,\n2027-01-19,7 PM,,,Net Gain,B,,\n");
    expect(typo.teamQuestions).toMatchObject([{ key: "net gain", options: [{ value: "Net Gains" }, { value: "new" }] }]);
    const div = "Date,Time,Home,Away,Division\n2027-01-05,7 PM,A,B,Rec\n2027-01-12,7 PM,A,B,rec\n";
    expect(plan(div).teams.map((t) => t.division)).toEqual(["Rec", "Rec"]);
    expect(plan(div + "2027-01-19,7 PM,A,C,Open\n").errors[0].message).toMatch(/two divisions/);
  });

  it("marks a game day after the last game as skipped, and checks sizes before comparing names", () => {
    const p = plan(HEAD + "2027-01-04,7 PM,,,A,B,,\n2027-01-06,7 PM,,,A,B,,\n2027-01-11,7 PM,,,A,B,,\n");
    expect(p.nights.at(-1)).toEqual({ plays_on: "2027-01-13", blackout: true });
    const huge = plan(HEAD + "2027-01-05,7 PM,,,A,B,,\n", { teamsCsv: `Team,Name\nA,${"x".repeat(200_000)}\n` });
    expect(huge.errors[0].message).toMatch(/too long/);
  });
});

describe("planImport", () => {
  it("works out the season from the files", () => {
    const p = plan(exampleScheduleCsv("sets"), { teamsCsv: EXAMPLE_TEAMS_CSV });
    expect(p.ready).toBe(true);
    expect(p).toMatchObject({
      suggestedName: "2027 Spring",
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
    const csv = HEAD + "2027-01-05,7 PM,Northside Gmy,Court 1,Net Gain,Spike Lee,,\n";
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
    const best = plan(HEAD + '2027-01-05,7 PM,,,A,B,,"25-1, 25-2"\n2027-01-07,8 PM,,,A,B,,"25-1, 1-25, 25-3"\n');
    expect(best.format).toEqual({ kind: "best_of", sets: 3 });
    expect(best.slots.map((s) => s.weekday)).toEqual([null, 2, 4]);
    const csv = HEAD + '2027-01-05,7 PM,,,A,B,,"25-1, 1-25, 25-3"\n2027-01-12,7 PM,,,A,B,,25-1\n';
    expect(plan(csv).fileQuestions).toMatchObject([{ key: "short", choice: null }]);
    expect(plan(csv).ready).toBe(false);
    expect(plan(csv, { answers: { short: "no" } }).errors.map((e) => e.line)).toEqual([3]);
    const counted = plan(csv, { answers: { short: "yes" } });
    expect(counted.ready).toBe(true);
    expect(importPayload(counted, "S", "s").games[1]).toMatchObject({ sets_played: 1 });
  });

  it("marks a skipped week", () => {
    const p = plan(HEAD + "2027-01-05,7 PM,,,A,B,,\n2027-01-19,7 PM,,,A,B,,\n");
    expect(p.weeks).toBe(2);
    expect(p.nights).toEqual([
      { plays_on: "2027-01-05", blackout: false },
      { plays_on: "2027-01-12", blackout: true },
      { plays_on: "2027-01-19", blackout: false },
    ]);
  });
});

describe("matchCourt", () => {
  const venue = (...names: string[]): KnownVenue => ({
    id: "v",
    name: "Riverside Park",
    nickname: "RP",
    courts: names.map((name) => ({ id: name, name })),
  });
  const match = (file: string, ...names: string[]) => matchCourt(file, venue(...names)).court?.name ?? null;

  it("drops the venue's name or nickname, and falls back on the number", () => {
    expect(match("Court 1", "RP Court 1", "RP Court 2")).toBe("RP Court 1");
    expect(match("Court 2", "Riverside Park Court 1", "Riverside Park Court 2")).toBe("Riverside Park Court 2");
    expect(match("Court 1", "Court 1 - Riverside Park")).toBe("Court 1 - Riverside Park");
    expect(match("RP Court 1", "Court 1")).toBe("Court 1");
    expect(match("Court 1", "RP1", "RP2")).toBe("RP1");
    expect(match("Court 1", "Sand 1", "Sand 2")).toBe("Sand 1");
    expect(matchCourt("court-1", venue("Court 1")).exact).toBe(true);
    expect(matchCourt("Court 1", venue("RP Court 1")).exact).toBe(false);
  });

  it("asks rather than guess", () => {
    expect(match("Court 1", "RP Court 1", "Court 1 - Riverside Park")).toBeNull();
    expect(match("Court 1", "Court 11")).toBeNull();
    expect(match("Field 1", "Court 1")).toBeNull();
    expect(match("Court 3", "Court 1", "Court 2")).toBeNull();
  });

  const csv = "Date,Time,Court,Team 1,Team 2\n2027-01-05,7 PM,Court 1,A,B\n2027-01-05,7 PM,Court 2,C,D\n";

  it("preselects the venue and courts, shows them, and follows a change of venue", () => {
    const rp = venue("RP Court 1", "RP Court 2");
    const other: KnownVenue = { id: "o", name: "Gym", courts: [{ id: "g", name: "Main" }] };
    const p = plan(csv, { venues: [rp, other] });
    expect(p.venueQuestions[0].choice).toBe("v");
    expect(p.courtQuestions.map((q) => [q.label, q.choice])).toEqual([
      ["Court 1 in your file is", "RP Court 1"],
      ["Court 2 in your file is", "RP Court 2"],
    ]);
    expect(p.ready).toBe(true);
    const moved = plan(csv, { venues: [rp, other], answers: { venues: { "": "o" } } });
    expect(moved.courtQuestions.map((q) => q.choice)).toEqual([null, null]);
  });

  it("asks when two courts in the file would share one saved court", () => {
    const two = csv.replace("Court 2", "Gym Court 1");
    const p = plan(two, { venues: [venue("RP Court 1")], answers: { venues: { "": "v" } } });
    expect(p.courtQuestions.map((q) => q.choice)).toEqual([null, null]);
  });

  it("suggests a free address", () => {
    expect(freeSlug("2027-spring", [])).toBe("2027-spring");
    expect(freeSlug("2027-spring", ["2027-spring", "2027-spring-2"])).toBe("2027-spring-3");
  });
});

describe("files from real spreadsheets", () => {
  const head = "Date,Time,Court,Type,Team 1,Team 2,Set 1,Set 2,Set 3,Set 4,Set 5\n";
  const read = (rows: string) => parseScheduleCsv(head + rows, volleyball);

  it("keeps a short last set, and takes a winner-only playoff row", () => {
    const r = read(
      "2027-01-05,18:30,1,Match,A,B,23-25,22-25,25-22,25-19,6-7\n2027-02-02,18:30,1,Semifinals,A,B,1-0,,,,\n2027-02-02,19:30,1,Match,A,B,1-0,,,,\n",
    );
    expect(r.errors.map((e) => e.line)).toEqual([4]);
    expect(r.games[0].sets).toHaveLength(5);
    expect(r.playoffs[0].winnerOnly).toBe(true);
  });

  it("never takes a spreadsheet's date for nothing, or drops a column quietly", () => {
    expect(read("2027-01-05,18:30,1,Match,A,B,25-20,20-25,15-Nov,,\n").errors[0].message).toContain('"15-Nov"');
    expect(read("2027-01-05,18:30,1,Match,A,B,21:15,,,,\n").errors).toHaveLength(1);
    expect(parseScheduleCsv(head.replace("Set 2", "Set 1"), volleyball).errors).toHaveLength(1);
    const soccer = parseScheduleCsv("2027-01-05,7 PM,Ants,Bees,3,1\n2027-01-12,7 PM,Ants,Bees,2,2\n", sportOf("soccer"));
    expect(soccer.games.map((g) => g.court)).toEqual(["", ""]);
    expect(soccer.games[0].sets).toEqual([{ home: 3, away: 1 }]);
    const courted = parseScheduleCsv("2027-01-05,7 PM,Court 1,Ants,Bees,3,1\n2027-01-12,7 PM,Court 2,Ants,Bees,2,2\n", sportOf("soccer"));
    expect(courted.errors).toEqual([]);
    expect(courted.games[0].court).toBe("Court 1");
  });

  it("asks about a Type that's nearly Match, and warns when it's all mornings", () => {
    const rows = "2027-01-05,06:30,1,Mtach,A,B,,,,,\n";
    expect(read(rows).unsureTypes).toEqual(["Mtach"]);
    expect(read(rows).games).toHaveLength(1);
    expect(parseScheduleCsv(head + rows, volleyball, { types: { mtach: "bracket" } }).playoffs).toHaveLength(1);
    expect(
      read(rows)
        .warnings.map((w) => w.message)
        .join(),
    ).toContain("morning");
    expect(plan(head + rows).ready).toBe(false);
  });
});
