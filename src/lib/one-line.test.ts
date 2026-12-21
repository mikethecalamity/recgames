import { describe, expect, it } from "vitest";
import { oneLine } from "./one-line";

describe("oneLine", () => {
  it("can't forge a line or reorder text", () => {
    expect(oneLine("  Sam\r\nNow: 25-0\u2028x\u0000\u202ey\t ")).toBe("Sam Now: 25-0 x y");
    expect(oneLine(7)).toBe("");
  });
});
