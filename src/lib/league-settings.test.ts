import { describe, expect, it } from "vitest";
import { changedKeys, parseLeagueSettings } from "./league-settings";

const form = (o: Record<string, string | undefined>) => {
  const f = new FormData();
  const base = {
    name: "Sandbar Volleyball",
    sport: "volleyball",
    timezone: "America/New_York",
    scorecard_mode: "captains",
    tiebreakers: "set_pct,head_to_head",
    set_format: "fixed",
    sets_per_match: "3",
    set_to: "25",
    last_set_to: "",
    win_by: "2",
    ...o,
  };
  for (const [k, v] of Object.entries(base)) if (v !== undefined) f.set(k, v);
  return f;
};

describe("parseLeagueSettings", () => {
  it("accepts a normal form", () => {
    const r = parseLeagueSettings(form({ homepage_url: "sandbar.example.com" }));
    expect("settings" in r && r.settings.tiebreakers).toEqual(["set_pct", "head_to_head"]);
    expect("settings" in r && r.settings.homepage_url).toBe("https://sandbar.example.com/");
    expect("settings" in r && r.settings.last_set_to).toBeNull();
  });
  it("rejects bad input", () => {
    for (const bad of [
      { name: " " },
      { timezone: "Mars/Base" },
      { scorecard_mode: "anyone" },
      { tiebreakers: "set_pct,nonsense" },
      { tiebreakers: "set_pct,set_pct" },
      { tiebreakers: "" },
      { set_format: "x" },
      { sets_per_match: "10" },
      { set_to: "0" },
      { last_set_to: "abc" },
      { win_by: "11" },
      { homepage_url: "nodots" },
    ]) {
      expect("error" in parseLeagueSettings(form(bad)), JSON.stringify(bad)).toBe(true);
    }
  });
});

describe("changedKeys", () => {
  it("lists what differs", () => {
    expect(changedKeys({ a: 1, b: [1] }, { a: 2, b: [1] })).toEqual(["a"]);
  });
});
