import { describe, expect, it } from "vitest";
import { activityDetail } from "./activity-lines";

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
