import { describe, expect, it } from "vitest";
import { linkPlayer, samePersonCheck, uniquePlayerSlug } from "./player-match";

const known = [
  { id: "1", slug: "michael-stone", first_name: "Michael", last_name: "Stone" },
  { id: "2", slug: "grace-hopper", first_name: "Grace", last_name: "Hopper" },
  { id: "3", slug: "sam-lee", first_name: "Sam", last_name: "Lee" },
  { id: "4", slug: "sam-lee-2", first_name: "sam", last_name: "lee" },
  { id: "5", slug: "player", first_name: "Анна", last_name: "Иванова" },
  { id: "6", slug: "jose-diaz", first_name: "José", last_name: "Díaz" },
  { id: "7", slug: "dee", first_name: "Dee", last_name: "" },
];
const link = (firstName: string, lastName: string) => {
  const r = linkPlayer({ firstName, lastName }, known);
  return { sure: r.sure, ids: r.candidates.map((c) => c.player_id) };
};

describe("linkPlayer", () => {
  it("links the one player with exactly that name, any case or alphabet", () => {
    expect(link("grace", "HOPPER")).toEqual({ sure: "2", ids: ["2"] });
    expect(link("анна", "Иванова")).toEqual({ sure: "5", ids: ["5"] });
  });
  it("asks about nicknames, typos and missing accents", () => {
    expect(link("Mike", "Stone")).toEqual({ sure: null, ids: ["1"] });
    expect(link("Grace", "Hoper")).toEqual({ sure: null, ids: ["2"] });
    expect(link("Jose", "Diaz")).toEqual({ sure: null, ids: ["6"] });
  });
  it("asks when two people share the name, or there's no last name to go on", () => {
    expect(link("Sam", "Lee")).toEqual({ sure: null, ids: ["3", "4"] });
    expect(link("Grace", "")).toEqual({ sure: null, ids: ["2"] });
    expect(link("Dee", "")).toEqual({ sure: null, ids: ["7"] });
  });
  it("finds nobody for a new name", () => {
    expect(link("Alan", "Turing")).toEqual({ sure: null, ids: [] });
  });
});

describe("uniquePlayerSlug", () => {
  it("adds a number when taken", () => {
    expect(uniquePlayerSlug("Ada", "Lovelace", new Set(["ada-lovelace", "ada-lovelace-2"]))).toBe("ada-lovelace-3");
    expect(uniquePlayerSlug("Ada", "Lovelace", new Set())).toBe("ada-lovelace");
    expect(uniquePlayerSlug("", "", new Set())).toBe("player");
  });
});

describe("samePersonCheck", () => {
  const typed = { first_name: "Grace", last_name: "Hopper" };
  it("stops when the players couldn't be loaded", () => {
    expect(samePersonCheck(typed, null, "Grace Hopper")).toHaveProperty("error");
  });
  it("asks about a name already here until the admin says it's someone new", () => {
    expect(samePersonCheck(typed, known, "")).toMatchObject({ name: "Grace Hopper", candidates: [{ player_id: "2" }] });
    expect(samePersonCheck(typed, known, "Grace Hopper")).toBeNull();
    expect(samePersonCheck(typed, known, "Grace Hoper")).toHaveProperty("candidates");
  });
  it("lets a new name through", () => {
    expect(samePersonCheck({ first_name: "Priya", last_name: "Nair" }, known, "")).toBeNull();
  });
});
