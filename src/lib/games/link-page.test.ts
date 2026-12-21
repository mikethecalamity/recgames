import { describe, expect, it } from "vitest";
import { arrangeCards, cardMode, cardState, rowsScore, scoreRows, scoreText, type LinkCard } from "./link-page";
import { checkScore } from "./scorecard";

const card = (over: Partial<LinkCard> = {}): LinkCard => ({
  id: "g",
  date: "2027-01-05",
  time: "19:00",
  court: null,
  playoffs: false,
  home: "Otters",
  away: "Herons",
  format: { kind: "fixed", sets: 3 },
  setWord: "set",
  score: { status: "final", sets: [], forfeit: null },
  result: "none",
  started: true,
  off: false,
  canSave: true,
  toCheck: false,
  canDispute: false,
  mine: false,
  withAdmins: false,
  ...over,
});

describe("cardState", () => {
  it("covers every state", () => {
    const states = [
      card({ off: true, withAdmins: true }),
      card({ withAdmins: true, toCheck: true }),
      card({ result: "entered", toCheck: true, canSave: false }),
      card({ result: "confirmed", canSave: false }),
      card({ result: "entered", mine: true }),
      card({ result: "entered", canSave: false }),
      card({ started: false, canSave: false }),
      card(),
      card({ canSave: false }),
    ].map(cardState);
    expect(states).toEqual(["off", "admins", "check", "confirmed", "waiting", "entered", "upcoming", "open", "closed"]);
  });
  it("shows boxes only to someone who may save", () => {
    expect(cardMode(card({ toCheck: true, canSave: false }))).toBe("check");
    expect(cardMode(card())).toBe("edit");
    expect(cardMode(card({ canSave: false }))).toBe("view");
  });
});

describe("arrangeCards", () => {
  it("puts checks first, then the next game, then the latest unscored night", () => {
    const items = arrangeCards(
      [
        card({ id: "old-unscored", date: "2027-01-05" }),
        card({ id: "scored", date: "2027-01-19", result: "confirmed" }),
        card({ id: "latest-unscored", date: "2027-01-12" }),
        card({ id: "later", date: "2027-02-02", started: false }),
        card({ id: "next", date: "2027-01-26", started: false }),
        card({ id: "check", date: "2027-01-05", result: "entered", toCheck: true }),
      ],
      "2027-01-20",
    );
    expect(items.map((i) => ("card" in i ? i.card.id : i.heading))).toEqual([
      "Check this score",
      "check",
      "Next game",
      "next",
      "Tue, Jan 12",
      "latest-unscored",
      "Tue, Jan 5",
      "old-unscored",
      "Tue, Jan 19",
      "scored",
      "Tue, Feb 2",
      "later",
    ]);
    expect(arrangeCards([], "2027-01-20")).toEqual([]);
  });
});

describe("score boxes", () => {
  it("round-trips, drops empty trailing sets and refuses a half-filled one", () => {
    const score = { status: "final" as const, sets: [{ home: 25, away: 20 }], forfeit: null };
    expect(scoreRows(score, 3)).toEqual([
      ["25", "20"],
      ["", ""],
      ["", ""],
    ]);
    expect(rowsScore(scoreRows(score, 3)).sets).toEqual(score.sets);
    expect("error" in checkScore(rowsScore([["25", ""]]), { kind: "fixed", sets: 1 })).toBe(true);
    expect(scoreText({ status: "forfeit", sets: [], forfeit: "away" }, "Otters", "Herons")).toBe("Otters forfeited");
  });
});
