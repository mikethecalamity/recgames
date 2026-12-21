import { describe, expect, it } from "vitest";
import { checkSeasonOverrides } from "./season-overrides";

const league = { sport: "volleyball", set_format: "fixed" as const, sets_per_match: 4 };
const none = { set_format: null, sets_per_match: null };

describe("checkSeasonOverrides", () => {
  it("keeps known keys, and null means the league's", () => {
    const r = checkSeasonOverrides({ scorecard_mode: null, evil: 1, sets_per_match: 5 }, league, none);
    expect(r).toEqual({ patch: { scorecard_mode: null, sets_per_match: 5 } });
  });
  it("refuses bad values", () => {
    expect("error" in checkSeasonOverrides({ scorecard_mode: "anyone" }, league, none)).toBe(true);
    expect("error" in checkSeasonOverrides({ tiebreakers: ["lucky"] }, league, none)).toBe(true);
    expect("error" in checkSeasonOverrides({ standings_columns: ["ties"] }, league, none)).toBe(true);
    expect("error" in checkSeasonOverrides({ standings_columns: [] }, league, none)).toBe(true);
    expect("error" in checkSeasonOverrides({ standings_columns: null }, league, none)).toBe(false);
    expect("error" in checkSeasonOverrides({ sets_per_match: 12 }, league, none)).toBe(true);
    expect("error" in checkSeasonOverrides("x", league, none)).toBe(true);
  });
  it("checks best of against the other value", () => {
    expect("error" in checkSeasonOverrides({ set_format: "best_of" }, league, none)).toBe(true);
    expect("error" in checkSeasonOverrides({ set_format: "best_of" }, league, { ...none, sets_per_match: 5 })).toBe(false);
  });
});
