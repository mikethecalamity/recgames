import { describe, expect, it } from "vitest";
import { byesOf, cardsInRow, currentWeek, isPast, scheduleWeeks } from "./schedule-weeks";

const night = (date: string, games = 1) => ({
  date,
  blackout: !games,
  games: Array.from({ length: games }, () => ({ status: "scheduled" })),
});
// Two nights in the first week, a week off, then another week
const weeks = scheduleWeeks([night("2027-01-05"), night("2027-01-07"), night("2027-01-12", 0), night("2027-01-19")]);

describe("schedule weeks", () => {
  it("groups Monday to Sunday and numbers only weeks with games", () => {
    expect(weeks.map((w) => [w.monday, w.number, w.nights.length])).toEqual([
      ["2027-01-04", 1, 2],
      ["2027-01-11", null, 1],
      ["2027-01-18", 2, 1],
    ]);
  });

  it("doesn't number the playoffs before the schedule is made", () => {
    const only = scheduleWeeks([{ ...night("2027-04-08"), playoffs: true }]);
    expect(only[0].number).toBeNull();
    expect(currentWeek(only, "2027-04-01")).toBe(0);
    expect(scheduleWeeks([night("2027-04-01"), { ...night("2027-04-08"), playoffs: true }]).map((w) => w.number)).toEqual([1, 2]);
  });

  it("finds this week, else the next with games", () => {
    expect(currentWeek(weeks, "2026-12-22")).toBe(0);
    expect(currentWeek(weeks, "2027-01-10")).toBe(0); // Sunday still belongs to its week
    expect(currentWeek(weeks, "2027-01-13")).toBe(2); // a week off
    expect(currentWeek(weeks, "2027-01-25")).toBe(-1);
  });

  it("hides what has a result, an earlier night, or should have ended by now", () => {
    const now = 1000;
    const past = (status: string, date: string | null, ends?: number) => isPast({ status, ends }, date, "2027-01-05", now);
    expect(past("final", "2027-01-05", 2000)).toBe(true);
    expect(past("scheduled", "2027-01-04")).toBe(true);
    expect(past("scheduled", "2027-01-05", 1000)).toBe(true);
    expect(past("scheduled", "2027-01-05", 1001)).toBe(false); // on now
    expect(past("scheduled", "2027-01-05")).toBe(false); // no time yet
    expect(past("postponed", null)).toBe(false);
  });
});

describe("byesOf", () => {
  const teams = ["a", "b", "c"].map((id) => ({ id }));
  const night = (playing: string[], more = {}) => ({ date: "2027-01-05", blackout: false, playoffs: false, games: [], playing, ...more });
  it("lists who has no game all week", () => {
    expect(byesOf([night(["a", "b"])], teams)).toEqual([{ id: "c" }]);
    expect(byesOf([night(["a", "b"]), night(["c", "a"])], teams)).toEqual([]);
  });
  it("has none in the playoffs or on a week off", () => {
    expect(byesOf([night(["a", "b"], { playoffs: true })], teams)).toEqual([]);
    expect(byesOf([night([], { blackout: true })], teams)).toEqual([]);
  });
});

describe("cardsInRow", () => {
  it.each([
    [1, "3"],
    [2, "22"],
    [3, "333"],
    [4, "2222"],
    [5, "33322"],
    [6, "333333"],
    [7, "3332222"],
    [8, "33333322"],
    [10, "3333332222"],
  ])("%i games", (n, rows) => expect(Array.from({ length: n }, (_, i) => cardsInRow(n, i)).join("")).toBe(rows));
});
