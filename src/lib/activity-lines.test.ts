import { describe, expect, it } from "vitest";
import { activityDetail, groupLines, groupRows } from "./activity-lines";

const names = { admins: new Map([["u1", "Jo Park"]]), players: new Map([["p1", "Sam Lee"]]), seasons: new Map([["s1", "Spring"]]) };
const line = (action: string, detail: Record<string, unknown>) => activityDetail({ action, detail }, names);

describe("activityDetail", () => {
  it("names the person, season and thing", () => {
    expect(line("player_added", { player_id: "p1" })).toBe("Sam Lee");
    expect(line("admin_role_changed", { user_id: "u1", role: "owner" })).toBe("Jo Park as an owner");
    expect(line("season_archived", { season_id: "s1", archived: true })).toBe("Spring · archived");
  });
  it("says who a message went to, not what it said", () => {
    expect(line("message_sent", { season: "s1", name: "Aces", message: "Hi", people: 9 })).toBe("Spring · Aces");
  });
  it("never shows contact info", () => {
    expect(line("org_admin_invited", { email: "sam@example.com", role: "admin" })).toBe("as an admin");
    expect(line("player_edited", { name: "Sam Lee", changes: [{ label: "Email", from: "a@example.com", to: "b@example.com" }] })).toBe(
      "Sam Lee (Email)",
    );
  });
});

describe("groupRows", () => {
  const row = (action: string, minute: number, detail = {}, user_id: string | null = "u1") => ({
    action,
    detail,
    user_id,
    league_id: "l1",
    at: new Date(Date.UTC(2026, 11, 1, 12, minute)).toISOString(),
  });
  const sizes = (rows: ReturnType<typeof row>[]) => groupRows(rows).map((g) => g.rows.length);

  it("puts a run of settings changes in one block, listing each setting once", () => {
    const rows = [
      row("league_playoffs_saved", 50, { brackets: 2 }),
      row("league_settings_saved", 40, { changed: ["sport", "tiebreakers"] }),
      row("league_settings_saved", 20, { changed: ["tiebreakers"] }),
    ];
    const [g, ...rest] = groupRows(rows);
    expect(rest).toEqual([]);
    expect(g.settings).toBe(true);
    const kinds = { league_settings_saved: "Changed league settings", league_playoffs_saved: "Changed the league's playoffs" };
    expect(groupLines(g.rows, names, kinds)).toEqual(["Changed the league's playoffs", "Changed league settings: Sport, Tiebreakers"]);
  });
  it("splits on a long gap, another person, another season or another kind of change", () => {
    expect(sizes([row("league_settings_saved", 50), row("league_settings_saved", 10)])).toEqual([1, 1]);
    expect(sizes([row("league_settings_saved", 50), row("league_settings_saved", 49, {}, "u2")])).toEqual([1, 1]);
    expect(sizes([row("season_dates_saved", 50, { season: "s1" }), row("season_dates_saved", 49, { season: "s2" })])).toEqual([1, 1]);
    expect(sizes([row("venue_saved", 50), row("venue_saved", 49), row("league_settings_saved", 48)])).toEqual([2, 1]);
  });
  it("never joins scores from captains' and refs' links, which name nobody", () => {
    expect(sizes([row("result", 50, {}, null), row("result", 49, {}, null)])).toEqual([1, 1]);
  });
});
