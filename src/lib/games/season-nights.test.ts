import { describe, expect, it } from "vitest";
import { seasonNights } from "./season-nights";

describe("seasonNights", () => {
  it("lists weekly nights, end date included", () => {
    expect(seasonNights("2027-01-05", "2027-01-19", 7).map((n) => n.plays_on)).toEqual(["2027-01-05", "2027-01-12", "2027-01-19"]);
  });
  it("marks blackouts and ignores dates between nights", () => {
    const n = seasonNights("2027-01-05", "2027-01-19", 7, ["2027-01-12", "2027-01-13"]);
    expect(n.map((x) => x.blackout)).toEqual([false, true, false]);
  });
  it("refuses bad input", () => {
    expect(() => seasonNights("2027-01-19", "2027-01-05", 7)).toThrow(/end before/);
    expect(() => seasonNights("2027-01-05", "2027-02-05", 0)).toThrow();
    expect(() => seasonNights("2027-01-05", "2027-02-05", 7, ["nope"])).toThrow();
    expect(() => seasonNights("2027-01-01", "2030-01-01", 1)).toThrow(/too many/);
  });
});
