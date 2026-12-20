import { describe, expect, it } from "vitest";
import { safeNext } from "./redirect";

describe("safeNext", () => {
  const origin = "https://recgames.app";
  it("allows paths and same-site URLs", () => {
    expect(safeNext("/admin/sandbar", origin)).toBe("/admin/sandbar");
    expect(safeNext("https://recgames.app/sandbar/2027?x=1", origin)).toBe("/sandbar/2027?x=1");
  });
  it("blocks other sites and protocol-relative tricks", () => {
    expect(safeNext("https://evil.com/admin", origin)).toBe("/admin");
    expect(safeNext("//evil.com", origin)).toBe("/admin");
    expect(safeNext("/.//evil.com", origin)).toBe("/admin");
    expect(safeNext("/a/..//evil.com", origin)).toBe("/admin");
    expect(safeNext("/\\evil.com", origin)).toBe("/admin");
    expect(safeNext(null, origin)).toBe("/admin");
  });
});
