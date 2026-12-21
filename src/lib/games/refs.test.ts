import { describe, expect, it } from "vitest";
import { copyMessage, courtsCovered, refsSummary, refWarnings } from "./refs";

describe("courtsCovered", () => {
  it("counts usual refs, not swaps", () => {
    const night = { officialId: "a", dayId: "d" };
    expect(courtsCovered(["c1", "c2"], [night])).toBe(0);
    expect(courtsCovered(["c1", "c2"], [{ officialId: "a", courtId: "c1" }])).toBe(1);
    expect(courtsCovered(["c1", "c2"], [{ officialId: "a" }])).toBe(2);
    expect(refsSummary(3, ["c1", "c2"], [{ officialId: "a" }])).toBe("3 refs · 2 courts covered");
    expect(refsSummary(1, [], [])).toBe("1 ref");
  });
});

describe("refWarnings", () => {
  const at = "2027-01-05T18:00:00Z";
  const name = () => "Ann";
  it("warns about two courts at once and playing at that time", () => {
    const games = [
      { id: "1", startsAt: at, teamIds: ["x", "y"], ref: "a" },
      { id: "2", startsAt: at, teamIds: ["z", "w"], ref: "a" },
    ];
    expect(refWarnings(games, new Map([["a", "w"]]), name).get("1")).toEqual([
      "Ann is on two courts at once.",
      "Ann is playing at this time.",
    ]);
  });
  it("is quiet for different times, no ref, or no time", () => {
    const games = [
      { id: "1", startsAt: at, teamIds: ["x"], ref: "a" },
      { id: "2", startsAt: "2027-01-05T19:00:00Z", teamIds: ["y"], ref: "a" },
      { id: "3", startsAt: null, teamIds: ["y"], ref: "a" },
      { id: "4", startsAt: at, teamIds: ["v"], ref: null },
    ];
    expect(refWarnings(games, new Map([["a", "w"]]), name).size).toBe(0);
  });
});

it("copyMessage says what was copied and skipped", () => {
  const name = (id: string) => (id === "c1" ? "Court 1" : "Court 2");
  expect(
    copyMessage({ refs: 2, inactive: 1, copied: ["c1"], unused: ["c2"], chosen: ["00000000-0000-0000-0000-000000000000"] }, name),
  ).toBe(
    "Copied 2 refs and the usual ref for Court 1. Skipped 1 inactive ref. Skipped Court 2: not used this season. Kept this season's choice for every game.",
  );
});
