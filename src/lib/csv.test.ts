import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";

describe("toCsv formula guard", () => {
  it("quotes cells that start with a formula character", () => {
    expect(toCsv([["=SUM(A1)", "+cmd", "-x", "@a", "	x", "ok"]])).toBe("'=SUM(A1),'+cmd,'-x,'@a,'	x,ok");
  });
  it("leaves numbers and phone numbers alone", () => {
    expect(toCsv([["+1 (555) 010-0100", "-5", "3.5", "555-0100", ""]])).toBe("+1 (555) 010-0100,-5,3.5,555-0100,");
  });
  it("round-trips through parseCsv", () => {
    const cells = ["=1+1", "+evil", "@x", "-y", "+1 555 0100", "plain", "'quoted"];
    expect(parseCsv(toCsv([cells]))[0]).toEqual(cells);
  });
});

describe("formula guard round trip", () => {
  it("gives back values that already start with a quote and a formula character", () => {
    for (const v of ["'=x", "''=x", "'-foo", "=SUM(A1)", "-2-3", "+1 (555) 123-4567", "-5", "plain"]) {
      expect(parseCsv(toCsv([[v]]))[0][0]).toBe(v);
    }
  });
  it("guards arithmetic that only looks like a number", () => {
    expect(toCsv([["-2-3"]])).toBe("'-2-3");
    expect(toCsv([["-5"]])).toBe("-5");
  });
});
