import { describe, expect, it } from "vitest";
import { seasonNights, weeksUntil } from "./season-nights";

const dates = (n: { plays_on: string; blackout: boolean }[]) => n.map((x) => (x.blackout ? `${x.plays_on} off` : x.plays_on));

describe("seasonNights", () => {
  it("counts the week of a night whose games moved to another date", () => {
    expect(dates(seasonNights("2027-01-05", 3, [2], ["2027-01-12"], ["2027-01-12"]))).toEqual([
      "2027-01-05",
      "2027-01-12 off",
      "2027-01-19",
    ]);
  });

  it("plays one weekday for the given number of weeks", () => {
    // 2027-01-05 is a Tuesday
    expect(dates(seasonNights("2027-01-05", 3, [2]))).toEqual(["2027-01-05", "2027-01-12", "2027-01-19"]);
  });

  it("a skipped week pushes the end a week later", () => {
    expect(dates(seasonNights("2027-01-05", 3, [2], ["2027-01-12"]))).toEqual(["2027-01-05", "2027-01-12 off", "2027-01-19", "2027-01-26"]);
  });

  it("two days a week: a week with one day skipped still counts", () => {
    expect(dates(seasonNights("2027-01-05", 2, [2, 4], ["2027-01-07"]))).toEqual([
      "2027-01-05",
      "2027-01-07 off",
      "2027-01-12",
      "2027-01-14",
    ]);
  });

  it("starts on the first game day on or after the start date", () => {
    // 2027-01-03 is a Sunday; the first Tuesday is the 5th
    expect(dates(seasonNights("2027-01-03", 1, [2]))).toEqual(["2027-01-05"]);
  });

  it("rejects a missing day or a bad number of weeks", () => {
    expect(() => seasonNights("2027-01-05", 3, [])).toThrow(/days/);
    expect(() => seasonNights("2027-01-05", 0, [2])).toThrow(/weeks/);
  });
});

it("weeksUntil never runs past the end date", () => {
  // Wednesdays and Saturdays from Wed Jan 6: the second Saturday is the 16th
  expect(weeksUntil("2027-01-06", "2027-01-15", [3, 6])).toBe(1);
  expect(weeksUntil("2027-01-06", "2027-01-16", [3, 6])).toBe(2);
  expect(weeksUntil("2027-01-05", "2027-04-06", [2])).toBe(14);
  expect(weeksUntil("2027-01-05", "2027-01-05", [2])).toBe(1);
  expect(weeksUntil("2027-01-05", "2027-01-06", [4])).toBe(0);
  expect(weeksUntil("2027-01-05", "2099-01-05", [2])).toBe(52);
});
