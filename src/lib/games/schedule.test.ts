import { describe, expect, it } from "vitest";
import { checkSchedule, describeIssue, type CheckMatch } from "./check-schedule";
import { addDays, isDate, playDates, weekday } from "./dates";
import { buildSchedule } from "./schedule";
import { pairKey } from "./slotting";

const teams = ["Otters", "Herons", "Badgers", "Foxes", "Moose", "Lynx", "Owls", "Voles"];

describe("dates", () => {
  it("checks, adds and finds weekdays", () => {
    expect(isDate("2027-01-12")).toBe(true);
    expect(isDate("2027-02-30")).toBe(false);
    expect(addDays("2027-12-28", 7)).toBe("2028-01-04");
    expect(weekday("2027-01-12")).toBe(2); // a Tuesday
  });

  it("skips blackout dates and pushes the season back", () => {
    expect(playDates("2027-01-05", 4, ["2027-01-19"])).toEqual(["2027-01-05", "2027-01-12", "2027-01-26", "2027-02-02"]);
  });
});

describe("buildSchedule", () => {
  it("builds a clash-free BVLA season", () => {
    const result = buildSchedule({ teams, cycles: 2, slots: 2, courts: 2, start: "2027-01-05", blackouts: ["2027-02-16"] });
    expect(result.games).toHaveLength(56);
    expect(new Set(result.games.map((g) => g.date)).size).toBe(14);
    expect(result.games.some((g) => g.date === "2027-02-16")).toBe(false);
    expect(result.byes).toEqual([]);
    const slotTime = ["19:00", "20:00"];
    const issues = checkSchedule(
      result.games.map((g, i) => ({
        id: String(i),
        round: g.round,
        date: g.date,
        time: slotTime[g.slot],
        court: `C${g.court}`,
        home: g.home,
        away: g.away,
      })),
      { blackouts: ["2027-02-16"] },
    );
    expect(issues).toEqual([]);
  });

  it("flags kept-apart teams only when they play each other", () => {
    const apart = new Set([pairKey("Otters", "Herons")]);
    const result = buildSchedule({ teams, cycles: 1, slots: 2, courts: 2, apart });
    expect(result.clashes).toHaveLength(1);
    expect(result.clashes[0].teams).toEqual(["Herons", "Otters"]);
  });

  it("lists byes for odd team counts", () => {
    const result = buildSchedule({ teams: teams.slice(0, 5), cycles: 1, slots: 1, courts: 2 });
    expect(result.byes).toHaveLength(5);
    expect(result.games.every((g) => g.date === null)).toBe(true);
  });
});

describe("checkSchedule", () => {
  const m = (id: string, over: Partial<CheckMatch>): CheckMatch => ({
    id,
    round: 1,
    date: "2027-01-05",
    time: "19:00",
    court: "C1",
    home: null,
    away: null,
    ...over,
  });

  it("finds double bookings, blackouts, rematches and kept-apart teams", () => {
    const issues = checkSchedule(
      [
        m("a", { home: "Otters", away: "Herons" }),
        m("b", { home: "Otters", away: "Foxes" }), // same court, same time, Otters twice
        m("c", { court: "C2", home: "Moose", away: "Lynx" }),
        m("d", { round: 2, date: "2027-01-12", home: "Herons", away: "Otters" }), // rematch next week
        m("e", { round: 3, date: "2027-01-19", home: "Owls", away: "Voles" }),
      ],
      { blackouts: ["2027-01-19"], apart: new Set([pairKey("Foxes", "Lynx")]) },
    );
    const kinds = issues.map((i) => i.kind).sort();
    expect(kinds).toEqual(["back_to_back_rematch", "blackout", "court_double_booked", "kept_apart", "team_double_booked"]);
    const names = issues.map((i) => describeIssue(i));
    expect(names).toContain("Otters is in two games at the same time.");
    expect(names).toContain("Foxes and Lynx play at the same time, but have players who can't.");
  });

  it("warns when a team plays twice in a week at different times", () => {
    const issues = checkSchedule([m("a", { home: "Otters", away: "Herons" }), m("b", { time: "20:00", home: "Otters", away: "Foxes" })]);
    expect(issues.map((i) => i.kind)).toEqual(["team_twice_in_round"]);
  });
});
