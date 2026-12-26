import { describe, expect, it } from "vitest";
import { endOfNight, newToken, zonedInstant } from "./links";
import {
  askedToCheck,
  checkScore,
  decideEntry,
  effectiveEntry,
  entrantRole,
  entryLabel,
  isScoreEntry,
  matchesForRef,
  orderNights,
  refFor,
  setRulesFor,
  type Actor,
  type EntryAction,
  type EntryMatch,
  type RefAssignment,
  type ScoreRole,
} from "./scorecard";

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

  it("lets a season override who enters scores", () => {
    expect(effectiveEntry(["refs"], null)).toEqual(["refs"]);
    expect(effectiveEntry(["refs"], ["captains", "players"])).toEqual(["captains", "players"]);
    expect(effectiveEntry(undefined, undefined)).toEqual(["captains"]);
    expect(entryLabel(["refs", "players"])).toBe("Refs, all players");
    expect([isScoreEntry([]), isScoreEntry(["fans"]), isScoreEntry(["refs", "refs"]), isScoreEntry(["coaches"])]).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});

const fresh: EntryMatch = {
  home: "otters",
  away: "herons",
  resultStatus: "none",
  enteredByTeam: null,
  ref: "riley",
  archived: false,
  started: true,
  calledOff: false,
  disputed: false,
  asked: false,
  refCanChange: false,
};
const waiting: EntryMatch = { ...fresh, resultStatus: "entered", enteredByTeam: "otters", asked: true };
const confirmed: EntryMatch = { ...fresh, resultStatus: "confirmed", asked: true };
const admin: Actor = { kind: "admin" };
const ref: Actor = { kind: "ref", officialId: "riley" };
const team = (kind: "coach" | "captain" | "player", teamId = "otters"): Actor => ({ kind, teamId });
const all: ScoreRole[] = ["refs", "coaches", "captains", "players"];
const actions = ["save", "confirm", "dispute"] as const;

const allowed = (entry: ScoreRole[], actor: Actor, m: EntryMatch, action: EntryAction = "save") => decideEntry(entry, actor, m, action).ok;

describe("decideEntry", () => {
  it("always lets admins save, as confirmed, whatever is picked", () => {
    for (const m of [fresh, waiting, confirmed, { ...fresh, disputed: true, calledOff: true, started: false }]) {
      expect(decideEntry(["captains"], admin, m)).toMatchObject({ ok: true, status: "confirmed" });
    }
    expect(allowed(all, admin, fresh, "dispute")).toBe(false);
  });

  it("refuses everyone on an archived season or with a team not known", () => {
    for (const actor of [admin, ref, team("coach"), team("captain"), team("player")]) {
      for (const action of actions) {
        expect(allowed(all, actor, { ...waiting, archived: true }, action)).toBe(false);
        expect(allowed(all, actor, { ...waiting, away: null }, action)).toBe(false);
      }
    }
  });

  it("refuses links before the game, when it's off, when disputed, and for other games", () => {
    for (const actor of [ref, team("coach"), team("captain"), team("player")]) {
      for (const action of actions) {
        expect(allowed(all, actor, { ...waiting, started: false }, action)).toBe(false);
        expect(allowed(all, actor, { ...waiting, calledOff: true }, action)).toBe(false);
        expect(allowed(all, actor, { ...waiting, disputed: true }, action)).toBe(false);
      }
    }
    for (const actor of [team("captain", "foxes"), team("player", "foxes")]) {
      for (const action of actions) expect(allowed(all, actor, waiting, action)).toBe(false);
    }
  });

  it("lets any ref save a confirmed score, but not change an admin's", () => {
    expect(allowed(["refs"], { kind: "ref", officialId: "jordan" }, fresh)).toBe(true);
    expect(decideEntry(["refs"], ref, fresh)).toMatchObject({ ok: true, status: "confirmed" });
    expect(allowed(["refs"], ref, waiting)).toBe(true);
    expect(allowed(["refs"], ref, confirmed)).toBe(false);
    expect(allowed(["refs"], ref, { ...confirmed, refCanChange: true })).toBe(true);
    expect(allowed(["captains"], ref, fresh)).toBe(false);
    expect(allowed(["refs"], ref, waiting, "confirm")).toBe(false);
    expect(allowed(["refs"], ref, confirmed, "dispute")).toBe(true);
  });

  it("lets only the picked roles enter, with captains also counting as players", () => {
    const can = (entry: ScoreRole[]) => (["coach", "captain", "player"] as const).filter((k) => allowed(entry, team(k), fresh));
    expect(can(["refs"])).toEqual([]);
    expect(can(["coaches"])).toEqual(["coach"]);
    expect(can(["captains"])).toEqual(["captain"]);
    expect(can(["players"])).toEqual(["captain", "player"]);
    expect(decideEntry(["captains"], team("captain"), fresh)).toEqual({ ok: true, status: "entered", enteredByTeam: "otters" });
  });

  it("lets the entering team fix its score until it's confirmed, and the other team only check it", () => {
    expect(decideEntry(["captains"], team("captain"), waiting)).toMatchObject({ ok: true, status: "entered" });
    expect(allowed(["captains"], team("captain"), waiting, "confirm")).toBe(false);
    const other = team("captain", "herons");
    expect(allowed(["captains"], other, waiting)).toBe(false);
    expect(decideEntry(["captains"], other, waiting, "confirm")).toEqual({ ok: true, status: "confirmed", enteredByTeam: "otters" });
    expect(decideEntry(["captains"], other, waiting, "dispute")).toMatchObject({ ok: true, status: "disputed" });
    expect(allowed(["captains"], other, { ...waiting, asked: false }, "confirm")).toBe(false);
    expect(allowed(["captains"], other, fresh, "confirm")).toBe(false);
    expect(allowed(["captains"], other, fresh, "dispute")).toBe(false);
    for (const k of ["coach", "captain", "player"] as const) {
      expect(allowed(all, team(k), confirmed)).toBe(false);
      expect(allowed(all, team(k), confirmed, "confirm")).toBe(false);
      expect(allowed(all, team(k), confirmed, "dispute")).toBe(true);
    }
  });
});

describe("who checks a score", () => {
  const roster = [
    { playerId: "cap", isCaptain: true },
    { playerId: "sam", isCaptain: false },
  ];
  it("asks the same role on the other team, else its captains, else nobody", () => {
    expect(askedToCheck("captain", roster)).toEqual(["cap"]);
    expect(askedToCheck("player", roster)).toEqual(["cap", "sam"]);
    expect(askedToCheck("coach", roster)).toEqual(["cap"]);
    expect(askedToCheck("captain", roster.slice(1))).toEqual([]);
  });
  it("counts a captain's entry as a captain's where captains enter", () => {
    expect(entrantRole(true, ["captains", "players"])).toBe("captain");
    expect(entrantRole(true, ["players"])).toBe("player");
    expect(entrantRole(false, ["players"])).toBe("player");
  });
});

describe("checkScore", () => {
  const three = { kind: "fixed", sets: 3 } as const;
  const set = (home: number, away: number) => ({ home, away });
  const final = (...sets: { home: number; away: number }[]) => ({ status: "final", sets });
  it("needs every set from a team, and lets an admin save part or clear", () => {
    expect(checkScore(final(set(25, 20)), three, { complete: true })).toEqual({ error: "Enter every set of the game." });
    expect("score" in checkScore(final(set(25, 20)), three)).toBe(true);
    expect("score" in checkScore(final(), three)).toBe(true);
    expect("score" in checkScore(final(set(25, 20), set(20, 25), set(25, 23)), three, { complete: true })).toBe(true);
  });
  it("refuses bad input", () => {
    for (const raw of [
      null,
      {},
      { status: "scheduled", sets: [] },
      final(set(20, 20)),
      final(set(-1, 25)),
      final(set(2.5, 25)),
      { status: "final", sets: [{ home: "25", away: 20 }] },
      final(set(25, 1), set(25, 1), set(25, 1), set(25, 1)),
      { status: "forfeit" },
    ]) {
      expect("error" in checkScore(raw, three), JSON.stringify(raw)).toBe(true);
    }
    expect("error" in checkScore({ status: "cancelled" }, three, { complete: true })).toBe(true);
  });
  it("warns about odd volleyball scores without blocking", () => {
    const r = checkScore(final(set(25, 24)), three, { rules: setRulesFor("volleyball", three) });
    expect("score" in r && r.warnings).toEqual(["Set 1: won by 1, not 2."]);
    expect(setRulesFor("soccer", three)).toBeUndefined();
    // The decider: 15 or 25 in a best of 3, 15 in a best of 5
    const decider = (sets: number, home: number, away: number) => {
      const format = { kind: "best_of" as const, sets };
      const even = Array.from({ length: sets - 1 }, (_, i) => (i % 2 ? set(20, 25) : set(25, 20)));
      const r = checkScore(final(...even, set(home, away)), format, { rules: setRulesFor("volleyball", format) });
      return "warnings" in r && r.warnings.length;
    };
    expect([decider(3, 15, 9), decider(3, 17, 15), decider(3, 25, 20), decider(3, 26, 24)]).toEqual([0, 0, 0, 0]);
    expect([decider(3, 20, 12), decider(3, 25, 24), decider(3, 13, 9), decider(5, 25, 20)]).toEqual([1, 1, 1, 1]);
  });
});

describe("orderNights", () => {
  it("puts the latest night missing scores first and future nights last", () => {
    const n = (date: string | null, unscored: number) => ({ date, unscored });
    const got = orderNights([n("2027-01-19", 2), n("2027-01-05", 1), n("2027-01-12", 0), n(null, 1), n("2027-01-26", 2)], "2027-01-20");
    expect(got.map((x) => x.date)).toEqual(["2027-01-19", "2027-01-05", "2027-01-12", "2027-01-26", null]);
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
