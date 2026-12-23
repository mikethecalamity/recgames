import { describe, expect, it } from "vitest";
import { firstNames } from "./public-refs";

const names = (...list: string[]) => [...firstNames(new Map(list.map((n, i) => [String(i), n]))).values()];

describe("firstNames", () => {
  it("adds a last initial only when two refs share a first name", () => {
    expect(names("Maya O.", "Theo Q.", "Maya O.")).toEqual(["Maya", "Theo", "Maya"]);
    expect(names("Maya O.", "maya R.", "Theo Q.")).toEqual(["Maya O", "maya R", "Theo"]);
    expect(names("Maya", "Maya O.")).toEqual(["Maya", "Maya O"]);
  });
  it("keeps full last names for whoever may see them", () => {
    expect(names("Maya Okafor", "Theo Quill")).toEqual(["Maya Okafor", "Theo Quill"]);
  });
});
