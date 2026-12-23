import { describe, expect, it } from "vitest";
import { contactGap, copyMessage, courtsCovered, gameMinutes, refsSummary, refWarnings } from "./refs";

describe("courtsCovered", () => {
  it("counts usual refs, not swaps", () => {
    const night = { officialId: "a", dayId: "d" };
    expect(courtsCovered(["c1", "c2"], [night])).toBe(0);
    expect(courtsCovered(["c1", "c2"], [{ officialId: "a", courtId: "c1" }])).toBe(1);
    expect(courtsCovered(["c1", "c2"], [{ officialId: "a" }])).toBe(2);
    expect(refsSummary(3, ["c1", "c2"], [{ officialId: "a" }])).toBe("3 refs · 2 venues covered");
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
      "Ann is at two venues at once.",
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

describe("overlaps", () => {
  const slot = (starts_at: string, weekday: number | null = null) => ({ weekday, starts_at });
  it("takes a game's length from the closest time slots, at most an hour", () => {
    expect(gameMinutes([])).toBe(60);
    expect(gameMinutes([slot("18:00:00"), slot("18:45:00"), slot("18:50:00", 2)])).toBe(45);
    expect(gameMinutes([slot("18:00"), slot("21:00")])).toBe(60);
  });
  it("warns when games overlap, not when one follows the other", () => {
    const at = (t: string) => ({ id: t, startsAt: `2027-01-05T${t}:00Z`, teamIds: [], ref: "a" });
    const warned = (a: string, b: string) => refWarnings([at(a), at(b)], new Map(), () => "Ann", 60).size;
    expect(warned("18:00", "18:30")).toBe(2);
    expect(warned("18:00", "19:00")).toBe(0);
  });
});

it("copyMessage says what was copied and skipped", () => {
  const name = (id: string) => (id === "c1" ? "Court 1" : "Court 2");
  expect(
    copyMessage({ refs: 2, inactive: 1, copied: ["c1"], unused: ["c2"], chosen: ["00000000-0000-0000-0000-000000000000"] }, name),
  ).toBe(
    "Copied 2 refs and the default ref for Court 1. Skipped 1 inactive ref. Skipped Court 2: not used this season. Kept this season's choice for every game.",
  );
});

describe("contactGap", () => {
  const who = (phone: string | null, email: string | null) => ({ phone, email });
  it("warns only when the scorecard can't go, and softly when it goes by email instead", () => {
    expect(contactGap("Pat Rivera", who(null, null), true, "phone", "text")).toEqual({
      soft: false,
      text: "Pat Rivera has no phone number or email, so they can't be sent their scorecard",
    });
    expect(contactGap("Pat Rivera", who(null, "p@example.com"), true, "phone", "text")).toEqual({
      soft: true,
      text: "Pat Rivera has no phone number, so their scorecard goes by email",
    });
    expect(contactGap("Pat Rivera", who("5550100123", null), true, "phone", "text")).toBeNull();
    // Texting off, or an email-only organization: a phone is no use
    expect(contactGap("Pat Rivera", who("5550100123", null), false, "phone", "text")?.text).toContain("has no email,");
    expect(contactGap("Pat Rivera", who("5550100123", null), true, "email", "text")?.soft).toBe(false);
    expect(contactGap("Pat Rivera", who(null, "p@example.com"), false, "phone", "text")).toBeNull();
    // How the season sends them counts too
    expect(contactGap("Pat Rivera", who("5550100123", null), true, "phone", "email")).toMatchObject({ soft: false });
    expect(contactGap("Pat Rivera", who("5550100123", null), true, "phone", "both")).toMatchObject({ soft: true });
    expect(contactGap("Pat Rivera", who("5550100123", "p@example.com"), true, "phone", "both")).toBeNull();
  });
});
