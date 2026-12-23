import { describe, expect, it } from "vitest";
import { audience, changeMessage, planChange, recipients, type Change, type ChangeNight, type Plan } from "./night-change";

const game = { home: "otters", away: "herons", officialId: "riley" };
const night = (date: string, extra: Partial<ChangeNight> = {}): ChangeNight => ({
  id: date,
  date,
  playoffs: false,
  off: false,
  games: [game],
  stays: false,
  ...extra,
});
// Tuesdays and Thursdays, then a playoff Tuesday. 2027-01-05 is a Tuesday
const TUE = ["2027-01-05", "2027-01-12", "2027-01-19"];
const THU = ["2027-01-07", "2027-01-14", "2027-01-21"];
const season = [...TUE, ...THU].map((d) => night(d));
const final = night("2027-01-26", { playoffs: true, games: [{ home: null, away: null, officialId: null }] });
const today = "2027-01-04";
const plan = (nights: ChangeNight[], id: string, change: Change, playoffs?: boolean) => {
  const p = planChange(nights, id, change, today, playoffs);
  if ("error" in p) throw new Error(p.error);
  return p;
};
const dates = (p: Plan) => p.moves.map((m) => `${m.from}>${m.to}`);

describe("planChange", () => {
  it("moves one night to a date, and nothing else", () => {
    const p = plan([...season, final], TUE[1], { kind: "move", to: "2027-01-16" });
    expect(dates(p)).toEqual(["2027-01-12>2027-01-16"]);
    expect(p).toMatchObject({ skip: false, playoffs: null, playoffDays: 0 });
  });

  it("shifts only that weekday's nights, from that one on", () => {
    const p = plan(season, TUE[1], { kind: "shift" });
    expect(dates(p)).toEqual(["2027-01-12>2027-01-19", "2027-01-19>2027-01-26"]);
    expect(p.skip).toBe(true);
  });

  it("jumps a night that was already cancelled", () => {
    const nights = [night(TUE[0]), night(TUE[1], { games: [], stays: true }), night(TUE[2])];
    expect(dates(plan(nights, TUE[0], { kind: "shift" }))).toEqual(["2027-01-05>2027-01-19", "2027-01-19>2027-01-26"]);
  });

  it("jumps skipped dates when shifting", () => {
    const nights = [night(TUE[0]), night(TUE[1], { off: true, games: [] }), night(TUE[2])];
    expect(dates(plan(nights, TUE[0], { kind: "shift" }))).toEqual(["2027-01-05>2027-01-19", "2027-01-19>2027-01-26"]);
  });

  it("keeps playoff nights in order", () => {
    const second = night("2027-02-02", { playoffs: true, games: final.games });
    const p = planChange([final, second], final.id, { kind: "move", to: "2027-02-03" }, today);
    expect(p).toEqual({ error: "Playoff nights have to stay in order: this one can't pass Tue Feb 2." });
    expect(planChange([final, second], final.id, { kind: "move", to: "2027-01-28" }, today)).not.toHaveProperty("error");
  });

  it("moves the playoffs when the regular season runs into them, unless told not to", () => {
    const p = plan([...season, final], TUE[1], { kind: "shift" });
    expect(p.playoffs).toEqual({ from: "2027-01-26", to: "2027-02-02", must: true });
    expect(dates(p)).toContain("2027-01-26>2027-02-02");
    expect(p.playoffDays).toBe(7);
    expect(planChange([...season, final], TUE[1], { kind: "shift" }, today, false)).toEqual({
      error: "The playoffs are on Tue Jan 26. Move them too, or pick another date.",
    });
  });

  it("offers to move the playoffs when there's a gap before them", () => {
    const later = { ...final, id: "f", date: "2027-02-09" };
    expect(plan([...season, later], TUE[1], { kind: "end" })).toMatchObject({ playoffDays: 0, playoffs: { must: false } });
    expect(plan([...season, later], TUE[1], { kind: "end" }, true)).toMatchObject({ playoffDays: 7 });
  });

  it("moves a night to the week after that weekday's last", () => {
    expect(dates(plan([...season, final], TUE[0], { kind: "end" }))).toEqual(["2027-01-05>2027-01-26", "2027-01-26>2027-02-02"]);
    expect(planChange(season, TUE[2], { kind: "end" }, today)).toEqual({
      error: "This is already the last Tuesday of the regular season.",
    });
  });

  it("a playoff night: every later one moves with it, and it can't be cancelled", () => {
    const second = { ...final, id: "f2", date: "2027-01-28" };
    expect(dates(plan([...season, final, second], final.id, { kind: "shift" }))).toEqual([
      "2027-01-26>2027-02-02",
      "2027-01-28>2027-02-04",
    ]);
    expect(planChange([final], final.id, { kind: "cancel" }, today)).toHaveProperty("error");
  });

  it("won't land on games, on a played part of a night, or in the past", () => {
    expect(planChange(season, TUE[1], { kind: "move", to: THU[0] }, today)).toHaveProperty("error");
    expect(planChange(season, TUE[1], { kind: "move", to: "2027-01-02" }, today)).toHaveProperty("error");
    expect(planChange(season, TUE[1], { kind: "move", to: "" }, today)).toHaveProperty("error");
    const half = [night(TUE[0]), night(TUE[1], { stays: true }), night(TUE[2])];
    expect(planChange(half, TUE[0], { kind: "shift" }, today)).toHaveProperty("error");
    expect(dates(plan(half, TUE[1], { kind: "shift" }))).toEqual(["2027-01-12>2027-01-19", "2027-01-19>2027-01-26"]);
    expect(planChange([night(TUE[0], { games: [], stays: true })], TUE[0], { kind: "cancel" }, today)).toHaveProperty("error");
  });
});

describe("who is told, and what", () => {
  const people = {
    roster: [
      { playerId: "ana", teamId: "otters" },
      { playerId: "bo", teamId: "herons" },
      { playerId: "cy", teamId: "foxes" },
    ],
    officials: [
      { officialId: "riley", playerId: "rp" },
      { officialId: "sky", playerId: "sp" },
    ],
  };
  it("tells the teams on the nights that change, and their refs when asked", () => {
    const p = plan(season, TUE[1], { kind: "cancel" });
    expect(audience(season, p, people, false)).toEqual(["ana", "bo"]);
    expect(audience(season, p, people, true)).toEqual(["ana", "bo", "rp"]);
  });
  it("messages one team, or everyone with the refs, each person once", () => {
    const all = { ...people, officials: [...people.officials, { officialId: "x", playerId: "ana" }] };
    expect(recipients(all, new Set(["otters"]), new Set())).toEqual(["ana"]);
    expect(recipients(all, "all", "all").toSorted()).toEqual(
      [...new Set([...people.roster, ...all.officials].map((p) => p.playerId))].toSorted(),
    );
  });
  it("tells everyone when a playoff game's teams aren't known", () => {
    expect(audience([...season, final], plan([...season, final], TUE[1], { kind: "shift" }), people, false)).toHaveLength(3);
  });
  it("writes the message", () => {
    const say = (c: Change) => changeMessage(season[1], c, plan([...season, final], TUE[1], c));
    expect(say({ kind: "cancel" })).toBe("Games on Tue Jan 12 are cancelled and won't be made up.");
    expect(say({ kind: "move", to: "2027-01-16" })).toBe("Games on Tue Jan 12 are moved to Sat Jan 16, same times and places.");
    expect(say({ kind: "shift" })).toBe(
      "No games on Tue Jan 12. They're now on Tue Jan 19, and every Tuesday after that moves back a week too. The playoffs now start Tue Feb 2.",
    );
  });
});
