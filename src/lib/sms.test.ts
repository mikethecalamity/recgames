import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { toE164 } = await import("./sms");

describe("toE164", () => {
  it("formats US numbers", () => {
    expect(toE164("516-643-2235")).toBe("+15166432235");
    expect(toE164("(516) 643 2235")).toBe("+15166432235");
    expect(toE164("1 516 643 2235")).toBe("+15166432235");
    expect(toE164("+44 20 7946 0958")).toBe("+442079460958");
  });
  it("rejects things that aren't numbers", () => {
    expect(toE164("643-2235")).toBeNull();
    expect(toE164("")).toBeNull();
  });
});
