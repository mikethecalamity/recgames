import { describe, expect, it } from "vitest";
import { safeNext } from "./redirect";

describe("safeNext", () => {
  const origin = "https://recgames.app";
  it("allows paths and same-site URLs", () => {
    expect(safeNext("/admin/sandbar", origin)).toBe("/admin/sandbar");
    expect(safeNext("https://recgames.app/sandbar/2027?x=1", origin)).toBe("/sandbar/2027?x=1");
  });
  it("takes the address with or without www as the same site", () => {
    const invite = "/account?welcome=sandbar%2Fmain";
    expect(safeNext(`https://recgames.app${invite}`, "https://www.recgames.app")).toBe(invite);
    expect(safeNext(`https://www.recgames.app${invite}`, origin)).toBe(invite);
    expect(safeNext("https://www.evil.com/admin", origin)).toBe("/admin");
    expect(safeNext("https://www.recgames.app.evil.com/admin", origin)).toBe("/admin");
    expect(safeNext("http://recgames.app/admin/x", origin)).toBe("/admin");
  });
  it("blocks other sites and protocol-relative tricks", () => {
    expect(safeNext("https://evil.com/admin", origin)).toBe("/admin");
    expect(safeNext("//evil.com", origin)).toBe("/admin");
    expect(safeNext("/.//evil.com", origin)).toBe("/admin");
    expect(safeNext("/a/..//evil.com", origin)).toBe("/admin");
    expect(safeNext("/\\evil.com", origin)).toBe("/admin");
    expect(safeNext("blob:https://recgames.app/x", origin)).toBe("/admin");
    expect(safeNext(null, origin)).toBe("/admin");
  });
});
