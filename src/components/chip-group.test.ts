import { describe, expect, it } from "vitest";
import { balancedRows } from "./chip-group";

// 4 chips fit in 162px (4×36 + 3×6), 5 in 204px, 7 in 288px
describe("balancedRows", () => {
  it("keeps one line when everything fits", () => expect(balancedRows(5, 204)).toEqual([5]));
  it("splits 8 into 4 + 4 when 7 fit", () => expect(balancedRows(8, 288)).toEqual([4, 4]));
  it("splits 9 into 5 + 4 when 7 fit", () => expect(balancedRows(9, 288)).toEqual([5, 4]));
  it("uses three even lines when needed", () => expect(balancedRows(12, 162)).toEqual([4, 4, 4]));
  it("splits 13 into 5 + 4 + 4 when 5 fit", () => expect(balancedRows(13, 204)).toEqual([5, 4, 4]));
});
