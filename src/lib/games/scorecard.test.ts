import { describe, expect, it } from "vitest";
import { endOfNight, newToken, zonedInstant } from "./links";
import { decideEntry, effectiveMode, matchesForRef, refFor, type EntryMatch, type RefAssignment } from "./scorecard";

describe("ref assignments", () => {
  const assignments: RefAssignment[] = [
    { officialId: "riley", courtId: "court-1" },
    { officialId: "jordan", courtId: "court-2" },
    { officialId: "sky", dayId: "week-5" }, // sub for the whole night
    { officialId: "pat", dayId: "week-6", courtId: "court-2" }, // sub on one court
    { officialId: "quinn", matchId: "m-99" }, // one match
    { officialId: null, dayId: "week-7" }, // no refs that night
  ];
  const m = (id: string, dayId: string, courtId: string) => ({ id, dayId, courtId });

  it("uses the most specific rule: match, night and court, night, court, season", () => {
    expect(refFor(m("m-1", "week-1", "court-1"), assignments)).toBe("riley");
    expect(refFor(m("m-2", "week-1", "court-2"), assignments)).toBe("jordan");
    expect(refFor(m("m-3", "week-5", "court-2"), assignments)).toBe("sky");
    expect(refFor(m("m-4", "week-6", "court-1"), assignments)).toBe("riley");
    expect(refFor(m("m-5", "week-6", "court-2"), assignments)).toBe("pat");
    expect(refFor(m("m-99", "week-6", "court-2"), assignments)).toBe("quinn");
    expect(refFor(m("m-6", "week-7", "court-1"), assignments)).toBeNull();
    expect(refFor(m("m-7", "week-1", "court-3"), assignments)).toBeNull();
  });

  it("lists a ref's matches in time order", () => {
    const night = [
      { ...m("late", "week-1", "court-1"), startsAt: "2027-01-05T20:00" },
      { ...m("early", "week-1", "court-1"), startsAt: "2027-01-05T19:00" },
      { ...m("other", "week-1", "court-2"), startsAt: "2027-01-05T19:00" },
    ];
    expect(matchesForRef("riley", night, assignments).map((x) => x.id)).toEqual(["early", "late"]);
  });

  it("lets a season override the league's scorecard mode", () => {
    expect(effectiveMode("ref", null)).toBe("ref");
    expect(effectiveMode("ref", "captains")).toBe("captains");
  });
});

describe("decideEntry", () => {
  const fresh: EntryMatch = { home: "otters", away: "herons", resultStatus: "none", enteredByTeam: null, ref: "riley" };

  it("lets admins and the match's ref save a final result", () => {
    expect(decideEntry("captains", { kind: "admin" }, { ...fresh, resultStatus: "confirmed" })).toMatchObject({
      ok: true,
      status: "confirmed",
    });
    expect(decideEntry("ref", { kind: "ref", officialId: "riley" }, fresh)).toMatchObject({ ok: true, status: "confirmed" });
    expect(decideEntry("ref", { kind: "ref", officialId: "jordan" }, fresh)).toMatchObject({ ok: false });
  });

  it("keeps captains and players out in Ref only mode", () => {
    expect(decideEntry("ref", { kind: "captain", teamId: "otters" }, fresh)).toMatchObject({ ok: false });
  });

  it("has one captain enter and the other confirm", () => {
    const entered = decideEntry("captains", { kind: "captain", teamId: "otters" }, fresh);
    expect(entered).toEqual({ ok: true, status: "entered", enteredByTeam: "otters" });
    const waiting = { ...fresh, resultStatus: "entered" as const, enteredByTeam: "otters" };
    expect(decideEntry("captains", { kind: "captain", teamId: "otters" }, waiting)).toMatchObject({ status: "entered" });
    expect(decideEntry("captains", { kind: "captain", teamId: "herons" }, waiting)).toMatchObject({ status: "confirmed" });
    // Changed scores go back to the first team
    expect(decideEntry("captains", { kind: "captain", teamId: "herons" }, waiting, true)).toEqual({
      ok: true,
      status: "entered",
      enteredByTeam: "herons",
    });
    expect(decideEntry("captains", { kind: "captain", teamId: "herons" }, { ...waiting, resultStatus: "confirmed" })).toMatchObject({
      ok: false,
    });
  });

  it("only lets players enter in All players mode, and only for their own match", () => {
    expect(decideEntry("captains", { kind: "player", teamId: "otters" }, fresh)).toMatchObject({ ok: false });
    expect(decideEntry("players", { kind: "player", teamId: "otters" }, fresh)).toMatchObject({ ok: true, status: "entered" });
    expect(decideEntry("players", { kind: "player", teamId: "foxes" }, fresh)).toMatchObject({ ok: false });
  });
});

describe("links", () => {
  it("makes long URL-safe tokens", () => {
    const t = newToken();
    expect(t).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(newToken()).not.toBe(t);
  });

  it("expires at local midnight, through daylight saving changes", () => {
    expect(endOfNight("2027-01-12", "America/New_York").toISOString()).toBe("2027-01-13T05:00:00.000Z");
    expect(endOfNight("2027-07-13", "America/New_York").toISOString()).toBe("2027-07-14T04:00:00.000Z");
    // The night before clocks go forward (March 14, 2027 in the US)
    expect(endOfNight("2027-03-13", "America/New_York").toISOString()).toBe("2027-03-14T05:00:00.000Z");
    expect(endOfNight("2027-03-14", "America/New_York").toISOString()).toBe("2027-03-15T04:00:00.000Z");
    expect(endOfNight("2027-01-12", "America/Los_Angeles").toISOString()).toBe("2027-01-13T08:00:00.000Z");
    expect(zonedInstant("2027-01-12", "19:30", "America/Chicago").toISOString()).toBe("2027-01-13T01:30:00.000Z");
  });
});
