import { describe, expect, it } from "vitest";
import { cleanUrl, displayUrl } from "./url";

describe("cleanUrl", () => {
  it("adds https:// when missing and keeps existing schemes", () => {
    expect(cleanUrl("sandbar.org")).toEqual({ url: "https://sandbar.org/" });
    expect(cleanUrl(" http://sandbar.org/schedule ")).toEqual({ url: "http://sandbar.org/schedule" });
  });
  it("treats blank as no link", () => {
    expect(cleanUrl("")).toEqual({ url: null });
    expect(cleanUrl(null)).toEqual({ url: null });
  });
  it("rejects things that aren't web addresses", () => {
    expect(cleanUrl("not a link")).toHaveProperty("error");
    expect(cleanUrl("localhost")).toHaveProperty("error");
  });
});

describe("displayUrl", () => {
  it("drops the scheme, www and trailing slash", () => {
    expect(displayUrl("https://www.sandbar.org/")).toBe("sandbar.org");
    expect(displayUrl("https://sandbar.org/spring")).toBe("sandbar.org/spring");
  });
});
