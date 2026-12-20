import { describe, expect, it } from "vitest";
import { matchPlayer, uniquePlayerSlug } from "./player-match";

const known = [
  { id: "1", first_name: "Ada", last_name: "Lovelace", email: "ada@example.com" },
  { id: "2", first_name: "Grace", last_name: "Hopper", email: null },
  { id: "3", first_name: "Sam", last_name: "Lee", email: null },
  { id: "4", first_name: "sam", last_name: "lee", email: null },
];

describe("matchPlayer", () => {
  it("prefers the email", () => {
    expect(matchPlayer({ firstName: "A.", lastName: "L", email: "ADA@example.com" }, known)?.id).toBe("1");
  });
  it("falls back to an exact name, any case", () => {
    expect(matchPlayer({ firstName: "grace", lastName: "HOPPER", email: null }, known)?.id).toBe("2");
  });
  it("won't guess between two people with one name", () => {
    expect(matchPlayer({ firstName: "Sam", lastName: "Lee", email: null }, known)).toBeNull();
  });
  it("matches nobody new", () => {
    expect(matchPlayer({ firstName: "Alan", lastName: "Turing", email: "alan@example.com" }, known)).toBeNull();
  });
});

describe("uniquePlayerSlug", () => {
  it("adds a number when taken", () => {
    expect(uniquePlayerSlug("Ada", "Lovelace", new Set(["ada-lovelace", "ada-lovelace-2"]))).toBe("ada-lovelace-3");
    expect(uniquePlayerSlug("Ada", "Lovelace", new Set())).toBe("ada-lovelace");
    expect(uniquePlayerSlug("", "", new Set())).toBe("player");
  });
});
