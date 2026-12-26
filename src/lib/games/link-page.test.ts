import { describe, expect, it } from "vitest";
import {
  arrangeCards,
  cardMode,
  cardPill,
  cardState,
  draftText,
  entryHint,
  readDraft,
  openRows,
  matchNumbers,
  pageTitle,
  rowsScore,
  savedText,
  scoreRows,
  scoreText,
  type LinkCard,
} from "./link-page";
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
      card({ pending: "teams", off: true, canSave: false }),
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
    expect(states).toEqual(["pending", "off", "admins", "check", "confirmed", "waiting", "entered", "upcoming", "open", "closed"]);
  });
  it("says what a playoff game waits for", () => {
    const wait = (pending: LinkCard["pending"]) => cardPill(card({ pending, off: true, canSave: false }), false).label;
    expect([wait("teams"), wait("if-needed")]).toEqual(["Waiting for teams", "If needed"]);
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

describe("page words", () => {
  it("says tonight or the night", () => {
    expect(pageTitle("2027-01-05", "2027-01-05")).toBe("Scorecards for tonight");
    expect(pageTitle("2027-01-05", "2027-01-05", [{ time: "9:00 AM" }, { time: "12:00 PM" }])).toBe("Scorecards for today");
    expect(pageTitle("2027-01-05", "2027-01-05", [{ time: "4:00 PM" }, { time: "6:30 PM" }])).toBe("Scorecards for tonight");
    expect(pageTitle("2027-01-05", "2027-01-08")).toBe("Scorecards for Tue, Jan 5");
  });
  it("hints only at what applies", () => {
    expect(entryHint([card({ canSave: false, toCheck: true })])).toBeNull();
    expect(entryHint([card()])).toBe("Enter points for each set, then save that match.");
    expect(entryHint([card({ setWord: "Game", format: { kind: "best_of", sets: 3 } })])).toBe(
      "Enter points for each game, then save that match. Games that aren't needed lock by themselves.",
    );
    expect(entryHint([card({ format: { kind: "fixed", sets: 1 } })])).toBe("Enter the score, then save that match.");
    expect(entryHint([card({ format: { kind: "fixed", sets: 1 } })], true)).toBe("Enter the score. It saves by itself.");
    expect(entryHint([card()], true)).toBe("Enter points for each set. It saves by itself once they're all in.");
  });
  it("brings back a score that wasn't saved, with the score it was typed over", () => {
    const none = card().score;
    const rows: [string, string][] = [
      ["25", "21"],
      ["18", ""],
    ];
    const kept = draftText(rows, "none yet");
    expect(readDraft(kept, none, 2)).toEqual({ rows, base: "none yet" });
    expect(readDraft(kept, none, 3)).toBeNull();
    // It got there after all
    const all = draftText([["25", "21"]], "none yet");
    expect(readDraft(all, { ...none, sets: [{ home: 25, away: 21 }] }, 1)).toBeNull();
    for (const bad of [null, "", "{", "{}", '{"base":"none yet"}', draftText([["<b>", "1"]], "none yet")])
      expect(readDraft(bad, none, 1)).toBeNull();
  });
  it("locks the games a best of doesn't need, and opens them again when a score is corrected", () => {
    const bo3 = { kind: "best_of" as const, sets: 3 };
    expect(
      openRows(
        [
          ["25", "20"],
          ["25", "18"],
          ["", ""],
        ],
        bo3,
      ),
    ).toBe(2);
    expect(
      openRows(
        [
          ["25", "20"],
          ["18", "25"],
          ["15", "9"],
        ],
        bo3,
      ),
    ).toBe(3);
    // Halfway through typing, and a set that's level, decide nothing
    expect(
      openRows(
        [
          ["25", "20"],
          ["25", ""],
          ["", ""],
        ],
        bo3,
      ),
    ).toBe(3);
    expect(
      openRows(
        [
          ["25", "20"],
          ["20", "20"],
          ["", ""],
        ],
        bo3,
      ),
    ).toBe(3);
    expect(
      openRows(
        [
          ["25", "1"],
          ["25", "1"],
          ["25", "1"],
          ["", ""],
          ["", ""],
        ],
        { kind: "best_of", sets: 5 },
      ),
    ).toBe(3);
    // Every set counts in a fixed match
    expect(
      openRows(
        [
          ["25", "20"],
          ["25", "18"],
          ["", ""],
        ],
        { kind: "fixed", sets: 3 },
      ),
    ).toBe(3);
    // What was typed past them isn't sent
    const rows: [string, string][] = [
      ["25", "20"],
      ["25", "18"],
      ["15", "9"],
    ];
    expect(checkScore(rowsScore(rows.slice(0, openRows(rows, bo3))), bo3, { complete: true })).toMatchObject({ score: { sets: [{}, {}] } });
  });
  it("numbers a night's matches by the clock and lists one night without headings", () => {
    const cards = [card({ id: "pm", time: "1:00 PM" }), card({ id: "am", time: "10:00 AM" })];
    expect(matchNumbers(cards).get("am")).toEqual({ n: 1, of: 2 });
    expect(arrangeCards(cards, "2027-01-05").map((i) => "card" in i && i.card.id)).toEqual(["am", "pm"]);
  });
  it("pills", () => {
    expect(cardPill(card(), false)).toEqual({ label: "Not saved", tone: "gray" });
    expect(cardPill(card({ result: "confirmed" }), false)).toEqual({ label: "Saved", tone: "green" });
    expect(cardPill(card({ result: "entered", mine: true }), false).label).toBe("Saved");
    expect(cardPill(card({ result: "confirmed" }), true).label).toBe("Not saved");
    expect(cardPill(card({ result: "confirmed", canSave: false }), false).label).toBe("✓ Confirmed");
    expect(cardPill(card({ withAdmins: true, canSave: false }), false)).toEqual({ label: "With the admins", tone: "amber" });
  });
  it("only says standings when the score counts and nobody has to confirm", () => {
    expect(savedText("7:14 PM", false, false)).toBe("Saved at 7:14 PM. Standings updated.");
    expect(savedText("7:14 PM", true, false)).toBe("Saved at 7:14 PM. Waiting for the other team to confirm.");
    expect(savedText(null, false, true)).toBe("Saved.");
  });
});
