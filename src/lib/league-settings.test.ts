import { describe, expect, it } from "vitest";
import { changedKeys, parseLeagueSettings } from "./league-settings";

const form = (o: Record<string, string | undefined>) => {
  const f = new FormData();
  const base = {
    name: "Sandbar Volleyball",
    sport: "volleyball",
    timezone: "America/New_York",
    score_entry: "captains",
    tiebreakers: "set_pct,head_to_head",
    standings_columns: "match_wins,set_pct",
    set_format: "fixed",
    sets_per_match: "3",
    ...o,
  };
  for (const [k, v] of Object.entries(base)) if (v !== undefined) f.set(k, v);
  return f;
};

describe("parseLeagueSettings", () => {
  it("accepts a normal form", () => {
    const r = parseLeagueSettings(form({ homepage_url: "sandbar.example.com" }), "volleyball");
    expect("settings" in r && r.settings.tiebreakers).toEqual(["set_pct", "head_to_head"]);
    expect("settings" in r && r.settings.homepage_url).toBe("https://sandbar.example.com/");
  });
  it("leaves the name and homepage alone when the form doesn't have them (one league)", () => {
    const r = parseLeagueSettings(form({ name: undefined, homepage_url: undefined }), "volleyball");
    expect("settings" in r).toBe(true);
    expect("settings" in r && ("name" in r.settings || "homepage_url" in r.settings)).toBe(false);
  });
  it("reads the number of teams (empty = unset, 2 to 64)", () => {
    const n = (v: string | undefined) => {
      const r = parseLeagueSettings(form({ team_count: v }), "volleyball");
      return "settings" in r ? r.settings.team_count : "error";
    };
    expect([n("12"), n(""), n(undefined), n("1"), n("65")]).toEqual([12, null, null, "error", "error"]);
  });
  it("rejects bad input", () => {
    for (const bad of [
      { name: " " },
      { timezone: "Mars/Base" },
      { score_entry: "anyone" },
      { score_entry: undefined },
      { tiebreakers: "set_pct,nonsense" },
      { tiebreakers: "set_pct,set_pct" },
      { tiebreakers: "" },
      { standings_columns: "" },
      { standings_columns: "ties" },
      { standings_columns: "set_pct,set_pct" },
      { set_format: "x" },
      { sets_per_match: "10" },
      { sport: "curling" },
      { tiebreakers: "standings_points" },
      { set_format: "best_of", sets_per_match: "4" },
      { homepage_url: "nodots" },
    ]) {
      expect("error" in parseLeagueSettings(form(bad), "volleyball"), JSON.stringify(bad)).toBe(true);
    }
  });
});

describe("sports", () => {
  const ok = (r: ReturnType<typeof parseLeagueSettings>) => ("settings" in r ? r.settings : null);
  it("keeps a set sport's format", () => {
    const s = ok(parseLeagueSettings(form({ set_format: "best_of", sets_per_match: "5" }), "volleyball"));
    expect([s?.set_format, s?.sets_per_match]).toEqual(["best_of", 5]);
  });
  it("forces one set for a score sport", () => {
    const s = ok(
      parseLeagueSettings(
        form({ sport: "soccer", set_format: "best_of", sets_per_match: "5", tiebreakers: "standings_points", standings_columns: "ties" }),
        "soccer",
      ),
    );
    expect([s?.set_format, s?.sets_per_match]).toEqual(["fixed", 1]);
  });
  it("resets tiebreakers and format when the sport changes", () => {
    const s = ok(parseLeagueSettings(form({ sport: "basketball", tiebreakers: "set_pct" }), "volleyball"));
    expect(s?.tiebreakers).toEqual(["match_pct", "head_to_head", "point_diff"]);
    expect([s?.set_format, s?.sets_per_match]).toEqual(["fixed", 1]);
    expect(s?.standings_columns).not.toContain("set_pct");
  });
});

describe("changedKeys", () => {
  it("lists what differs", () => {
    expect(changedKeys({ a: 1, b: [1] }, { a: 2, b: [1] })).toEqual(["a"]);
  });
});
