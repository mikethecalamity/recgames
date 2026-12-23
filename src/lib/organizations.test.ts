import { describe, expect, it } from "vitest";
import { contactNeed, contactRuleError, isContactRule, leagueAdminPath, welcomePath } from "./organizations";

const both = { email: "a@example.com", phone: "5550100100" };
const none = { email: null, phone: null };

describe("contactRuleError", () => {
  it("no longer offers either", () => {
    expect(isContactRule("either")).toBe(false);
    expect(contactRuleError("phone", none)).not.toBeNull();
  });
  it("email and phone each need theirs", () => {
    expect(contactRuleError("email", { email: null, phone: "5550100100" })).not.toBeNull();
    expect(contactRuleError("email", both)).toBeNull();
    expect(contactRuleError("phone", { email: "a@example.com", phone: null })).not.toBeNull();
    expect(contactRuleError("phone", both)).toBeNull();
  });
  it("both needs both", () => {
    expect(contactRuleError("both", { email: "a@example.com", phone: null })).not.toBeNull();
    expect(contactRuleError("both", { email: null, phone: "5550100100" })).not.toBeNull();
    expect(contactRuleError("both", both)).toBeNull();
  });
  it("knows the rules", () => {
    expect(isContactRule("both")).toBe(true);
    expect(isContactRule("neither")).toBe(false);
  });
});

describe("leagueAdminPath", () => {
  it("builds a league's admin address", () => {
    expect(leagueAdminPath("harbor", "kids")).toBe("/harbor/admin/leagues/kids");
  });
});

describe("contactNeed", () => {
  it("names only what's missing under the rule", () => {
    expect(contactNeed("both", none)).toBe("Needs email and phone");
    expect(contactNeed("both", { email: "a@example.com", phone: null })).toBe("Needs a phone number");
    expect(contactNeed("both", { email: null, phone: "5550100100" })).toBe("Needs an email");
    expect(contactNeed("email", none)).toBe("Needs an email");
    expect(contactNeed("phone", none)).toBe("Needs a phone number");
    expect(contactNeed("both", both)).toBeNull();
  });
});

it("only leads to admin pages here", () => {
  expect(["sandbar", "sandbar/main", "admin", "system"].map(welcomePath)).toEqual([
    "/sandbar/admin",
    "/sandbar/admin/leagues/main",
    "/admin",
    "/system",
  ]);
  for (const bad of ["//evil.com", "a/b/c", "https://evil.com", "../x", "", null, ["a"]]) expect(welcomePath(bad)).toBeNull();
});
