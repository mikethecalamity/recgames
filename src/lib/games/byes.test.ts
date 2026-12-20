import { describe, expect, it } from "vitest";
import { byeCounts, byeWeeksByTeam } from "./byes";

describe("byeCounts", () => {
  it("is all zeros for well-spread byes", () => {
    // 14 weeks, two byes each, one in each half and 7 weeks apart
    expect(
      byeCounts(14, [
        [2, 9],
        [0, 7],
        [6, 13],
      ]),
    ).toEqual({ bye_balance: 0, bye_b2b: 0, bye_halves: 0, bye_spacing: 0 });
  });

  it("flags back-to-back byes, both in one half, and short gaps", () => {
    const c = byeCounts(14, [[3, 4]]);
    expect(c.bye_b2b).toBe(1);
    expect(c.bye_halves).toBe(1); // the second bye should be in weeks 8-14
    expect(c.bye_spacing).toBe(36); // a gap of 1 where 7 is even: 6 short, squared
  });

  it("prefers one short gap less than a very short one", () => {
    const close = byeCounts(14, [[0, 2]]).bye_spacing;
    const closer = byeCounts(14, [[0, 1]]).bye_spacing;
    expect(closer).toBeGreaterThan(close);
  });

  it("checks thirds for three byes", () => {
    // 15 weeks: thirds are weeks 1-5, 6-10, 11-15
    expect(byeCounts(15, [[1, 6, 12]]).bye_halves).toBe(0);
    expect(byeCounts(15, [[1, 3, 12]]).bye_halves).toBe(1);
  });

  it("asks for byes shared within one of even", () => {
    // 6 byes over 3 teams: two each; one team with 3 is one past the even share
    expect(byeCounts(14, [[0, 7, 12], [3, 10], [5]]).bye_balance).toBe(1);
    expect(
      byeCounts(14, [
        [0, 7],
        [3, 10],
        [5, 12],
      ]).bye_balance,
    ).toBe(0);
  });

  it("handles teams with no byes and empty leagues", () => {
    expect(byeCounts(10, [[], []])).toEqual({ bye_balance: 0, bye_b2b: 0, bye_halves: 0, bye_spacing: 0 });
    expect(byeCounts(10, [])).toEqual({ bye_balance: 0, bye_b2b: 0, bye_halves: 0, bye_spacing: 0 });
  });
});

describe("byeWeeksByTeam", () => {
  it("groups byes by team, ignoring unknown teams", () => {
    expect(
      byeWeeksByTeam(
        ["Otters", "Herons"],
        [
          { week: 3, team: "Herons" },
          { week: 0, team: "Herons" },
          { week: 1, team: "Nobody" },
        ],
      ),
    ).toEqual([[], [3, 0]]);
  });
});
