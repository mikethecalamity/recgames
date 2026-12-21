import { describe, expect, it } from "vitest";
import { addressClash, contactNeed, contactRuleError, isContactRule, leagueAdminPath } from "./organizations";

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

describe("addressClash", () => {
  const taken = { otherLeagueSlugs: ["kids"], mainSeasonSlugs: ["spring-2027"] };
  it("keeps main league seasons off other leagues' addresses", () => {
    expect(addressClash("season", "kids", taken)).toMatch(/kids/);
    expect(addressClash("season", "fall-2027", taken)).toBeNull();
  });
  it("keeps new leagues off main league seasons' addresses", () => {
    expect(addressClash("league", "spring-2027", taken)).toMatch(/spring-2027/);
    expect(addressClash("league", "juniors", taken)).toBeNull();
  });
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
