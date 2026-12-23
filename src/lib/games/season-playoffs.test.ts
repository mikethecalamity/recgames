import { describe, expect, it } from "vitest";
import { parsePlayoffs } from "./playoffs";
import { buildSeasonPlayoffs, countedMatches, seedStandings } from "./season-playoffs";

const seeds = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "seed", seed: from + i }));
const one = { all: { kind: "best_of", sets: 1 } };
const config = parsePlayoffs([
  {
    key: "toilet-bowl",
    name: "Toilet Bowl",
    kind: "double",
    size: 5,
    thirdPlace: false,
    reset: true,
    seeds: seeds(4, 8),
    format: one,
    schedule: { dates: ["2027-04-20"], startTime: "18:00", minutesPerSet: 30 },
  },
  {
    key: "finals",
    name: "Finals",
    kind: "single",
    size: 4,
    thirdPlace: false,
    reset: false,
    seeds: [...seeds(1, 3), { kind: "championOf", bracket: "toilet-bowl" }],
    format: { all: { kind: "best_of", sets: 3 } },
    schedule: { dates: ["2027-04-27"], startTime: "18:00", minutesPerSet: 30 },
  },
]);

describe("buildSeasonPlayoffs", () => {
  const { brackets, matches } = buildSeasonPlayoffs(config, ["c1", "c2"]);

  it("builds both brackets with placeholders, no teams, and dates from each bracket", () => {
    expect(brackets.map((b) => b.key)).toEqual(["toilet-bowl", "finals"]);
    expect(matches.every((m) => m.home_team_id === null && m.away_team_id === null)).toBe(true);
    expect(new Set(matches.filter((m) => m.bracket === "finals").map((m) => m.plays_on))).toEqual(new Set(["2027-04-27"]));
    expect(matches.filter((m) => m.bracket === "toilet-bowl").every((m) => m.plays_on === "2027-04-20" && m.format === "best_of")).toBe(
      true,
    );
    expect(matches.every((m) => m.court_id === null || ["c1", "c2"].includes(m.court_id))).toBe(true);
  });

  it("points the toilet bowl's reset game at the finals (viaReset)", () => {
    const reset = matches.find((m) => m.bracket === "toilet-bowl" && m.if_necessary)!;
    expect(reset.winner_to).toMatch(/^finals:/);
    const next = matches.find((m) => m.key === reset.winner_to)!;
    expect(next[reset.winner_to_side === "home" ? "home_source" : "away_source"]).toEqual({ kind: "winner", match: reset.key });
  });

  it("works with no courts", () => {
    expect(buildSeasonPlayoffs(config, []).matches.every((m) => m.court_id === null)).toBe(true);
  });

  it("builds a bracket without dates yet, its games undated", () => {
    const undated = config.map((b) => ({ ...b, schedule: { ...b.schedule, dates: [] } }));
    const { matches } = buildSeasonPlayoffs(undated, ["c1"]);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((m) => m.plays_on === null && m.time === null && m.court_id === null)).toBe(true);
  });
});

it("standings count regular-season results only, never an exhibition", () => {
  const m = { home_team_id: "a", away_team_id: "b", status: "final", bracket_id: null };
  const rows = [
    m,
    { ...m, status: "forfeit", exhibition: false },
    { ...m, exhibition: true },
    { ...m, bracket_id: "x" },
    { ...m, status: "scheduled" },
    { ...m, away_team_id: null },
  ];
  expect(countedMatches(rows)).toEqual(rows.slice(0, 2));
});

describe("seedStandings", () => {
  it("orders the teams", () => {
    const teams = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const win = (home: string, away: string) => ({
      home_team_id: home,
      away_team_id: away,
      status: "final" as const,
      format: "fixed" as const,
      sets: 1,
      winner_team_id: home,
      match_sets: [{ home_points: 25, away_points: 10 }],
    });
    const s = seedStandings(teams, [win("b", "a"), win("c", "a")], ["match_pct", "point_diff"], "wins", false);
    expect(s[2]).toBe("a");
  });
});
