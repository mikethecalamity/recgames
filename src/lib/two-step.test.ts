import { describe, expect, it } from "vitest";
import { codeMatches, hashCode, maskEmail, maskPhone, newCode } from "./two-step";

describe("two-step codes", () => {
  it("makes 6 digits", () => {
    for (let i = 0; i < 50; i++) expect(newCode()).toMatch(/^\d{6}$/);
  });
  it("checks codes against the hash", () => {
    const h = hashCode("u1", "012345");
    expect(codeMatches("u1", "012345", h)).toBe(true);
    expect(codeMatches("u1", " 012 345 ", h)).toBe(true);
    expect(codeMatches("u2", "012345", h)).toBe(false);
    expect(codeMatches("u1", "012346", h)).toBe(false);
    expect(codeMatches("u1", "12345", h)).toBe(false);
  });
  it("masks contact info", () => {
    expect(maskEmail("jamie.rivera@example.com")).toBe("jami••••••••@example.com");
    expect(maskEmail("jo@example.com")).toBe("j•••@example.com");
    expect(maskPhone("+14845550123")).toBe("xxx-xxx-0123");
  });
});
