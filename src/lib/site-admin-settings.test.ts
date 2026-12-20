import { describe, expect, it } from "vitest";
import { siteAdminLoginExpired } from "./site-admin-settings";

describe("site admin login age", () => {
  const now = new Date("2026-12-13T12:00:00Z").getTime();
  it("expires after 24 hours", () => {
    expect(siteAdminLoginExpired("2026-12-13T00:00:00Z", now)).toBe(false);
    expect(siteAdminLoginExpired("2026-12-12T11:59:00Z", now)).toBe(true);
  });
  it("treats a missing or bad time as expired", () => {
    expect(siteAdminLoginExpired(null, now)).toBe(true);
    expect(siteAdminLoginExpired("nope", now)).toBe(true);
  });
});
