import { describe, expect, it } from "vitest";
import { leadsTo, type OldAddress } from "./organizations";

const main = { id: "main", is_main: true };
const coed = { id: "coed", is_main: false };
const league = (slug: string, l: typeof main, name: string): OldAddress => ({
  slug,
  league_id: l.id,
  season_id: null,
  league: { name, is_main: l.is_main },
  season: null,
});
const season = (slug: string, l: typeof main, id: string, name: string): OldAddress => ({
  slug,
  league_id: l.id,
  season_id: id,
  league: { name: l.id, is_main: l.is_main },
  season: { name },
});
const old = [season("fall", main, "s1", "Fall 2026"), season("spring", coed, "s2", "Coed Spring"), league("sunday", coed, "Sunday Coed")];

describe("what an old address still leads to", () => {
  it("names the season that had it, but not for that season itself", () => {
    expect(leadsTo(old, "fall", { kind: "season", id: "s9", league: main })).toBe("Fall 2026");
    expect(leadsTo(old, "fall", { kind: "season", league: main })).toBe("Fall 2026");
    expect(leadsTo(old, "fall", { kind: "season", id: "s1", league: main })).toBeNull();
    expect(leadsTo(old, "winter", { kind: "season", league: main })).toBeNull();
  });

  it("keeps each league's seasons apart", () => {
    expect(leadsTo(old, "fall", { kind: "season", league: coed })).toBeNull();
    expect(leadsTo(old, "spring", { kind: "season", league: main })).toBeNull();
  });

  it("covers the main league's seasons and the other leagues, which share addresses", () => {
    expect(leadsTo(old, "sunday", { kind: "season", league: main })).toBe("Sunday Coed");
    expect(leadsTo(old, "sunday", { kind: "season", league: coed })).toBeNull();
    expect(leadsTo(old, "fall", { kind: "league" })).toBe("Fall 2026");
    expect(leadsTo(old, "spring", { kind: "league" })).toBeNull();
    expect(leadsTo(old, "sunday", { kind: "league", id: "coed" })).toBeNull();
    expect(leadsTo(old, "sunday", { kind: "league", id: "other" })).toBe("Sunday Coed");
  });
});
