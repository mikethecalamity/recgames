import { describe, expect, it } from "vitest";
import { logoPathFor, pickSponsors, type SponsorRow } from "./sponsors";

const row = (id: string, league_id: string | null = null, season_id: string | null = null) => ({ id, league_id, season_id }) as SponsorRow;
const rows = [row("org"), row("lg", "L"), row("own", "L", "S"), row("other", "M")];
const many = { id: "O", multiple_leagues: true };
const one = { id: "O", multiple_leagues: false };
const ids = (r: SponsorRow[]) => r.map((x) => x.id);

describe("pickSponsors", () => {
  const league = (sponsors_mode?: "none" | "org" | "add" | "own") => ({ id: "L", sponsors_mode });
  it("follows the league's mode, which only counts with several leagues", () => {
    const pick = (mode?: "none" | "org" | "add" | "own") => ids(pickSponsors(rows, many, league(mode)));
    expect(pick()).toEqual(["org"]);
    expect(pick("org")).toEqual(["org"]);
    expect(pick("add")).toEqual(["org", "lg"]);
    expect(pick("own")).toEqual(["lg"]);
    expect(pick("none")).toEqual([]);
    expect(ids(pickSponsors(rows, one, league("own")))).toEqual(["org"]);
    expect(ids(pickSponsors(rows, many))).toEqual(["org"]);
  });
  it("follows the season's mode", () => {
    const pick = (sponsors_mode: "none" | "league" | "add" | "own") =>
      ids(pickSponsors(rows, many, league("own"), { id: "S", sponsors_mode }));
    expect(pick("none")).toEqual([]);
    expect(pick("league")).toEqual(["lg"]);
    expect(pick("add")).toEqual(["lg", "own"]);
    expect(pick("own")).toEqual(["own"]);
    expect(ids(pickSponsors(rows, many, league("add"), { id: "S", sponsors_mode: "add" }))).toEqual(["org", "lg", "own"]);
  });
});

describe("logoPathFor", () => {
  const org = { ...many, logo_path: "org" };
  it("takes the nearest level that has one", () => {
    expect(logoPathFor(org, { logo_path: "league" }, { logo_path: "season" })).toBe("season");
    expect(logoPathFor(org, { logo_path: "league" }, { logo_path: null })).toBe("league");
    expect(logoPathFor(org, {}, {})).toBe("org");
    expect(logoPathFor({ ...org, multiple_leagues: false }, { logo_path: "league" })).toBe("org");
  });
});
