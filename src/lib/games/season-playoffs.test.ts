import type { PlacedMatch } from "./playoffs";
import { describe, expect, it } from "vitest";
import { doubleBooked, outOfOrder, parsePlayoffs } from "./playoffs";
import {
  beforeEnd,
  regularEnd,
  tooEarly,
  asSaved,
  buildSeasonPlayoffs,
  countedMatches,
  placedMatches,
  seedStandings,
} from "./season-playoffs";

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

describe("outOfOrder and doubleBooked", () => {
  const zone = "America/New_York";
  const names = new Map(config.map((b) => [b.key, b.name]));
  const { matches } = buildSeasonPlayoffs(config, ["c1", "c2"]);
  const put = (key: string, starts_at: string, court_id = "c1") =>
    placedMatches(asSaved(matches, zone, [{ bracket_key: key, starts_at, court_id }]), config, names);
  const key = (bracket: string, last: boolean) => {
    const all = matches.filter((m) => m.bracket === bracket).sort((a, b) => a.time!.localeCompare(b.time!));
    return (last ? all.at(-1)! : all[0]).key;
  };

  it("finds nothing wrong with the default times, whatever the bracket and venues", () => {
    expect(outOfOrder(placedMatches(asSaved(matches, zone), config, names))).toEqual([]);
    for (const kind of ["single", "double"] as const)
      for (let size = 2; size <= 24; size++)
        for (const courts of [1, 2, 3, 5]) {
          const cfg = parsePlayoffs([
            {
              ...config[0],
              kind,
              size,
              seeds: seeds(1, size),
              thirdPlace: true,
              schedule: { dates: ["2027-04-20", "2027-04-21"], startTime: "00:00", minutesPerSet: 10 },
            },
          ]);
          const built = buildSeasonPlayoffs(
            cfg,
            Array.from({ length: courts }, (_, i) => `c${i}`),
          );
          expect(outOfOrder(placedMatches(asSaved(built.matches, zone), cfg, names)).map((x) => x.text)).toEqual([]);
          expect(doubleBooked(placedMatches(asSaved(built.matches, zone), cfg, names))).toEqual([]);
        }
  });

  it("refuses a game before the one that feeds it, in its bracket or another", () => {
    expect(outOfOrder(put(key("toilet-bowl", false), "2027-04-21T03:00:00Z"))[0].text).toMatch(
      /can't start until Toilet Bowl · .* is over/,
    );
    // The last Toilet Bowl game after the finals its winner plays in
    const late = put(key("toilet-bowl", true), "2027-04-29T22:00:00Z");
    expect(outOfOrder(late)[0].text).toMatch(/^Finals · .* can't start until Toilet Bowl · /);
    expect(outOfOrder(late, new Set([key("finals", true)]))).toEqual([]);
    expect(outOfOrder(late, new Set([key("toilet-bowl", true)]))).toHaveLength(1);
  });

  it("keeps rounds in order even where a game feeds neither", () => {
    const g = (round: number, startsAt: string) => ({
      key: `r${round}`,
      bracket: "b",
      part: "winners" as const,
      round,
      name: `Round ${round}`,
      startsAt,
      minutes: 30,
      court: null,
      home: { kind: "seed" as const, seed: 1 },
      away: { kind: "seed" as const, seed: 2 },
    });
    expect(outOfOrder([g(1, "2027-04-20T23:00:00Z"), g(2, "2027-04-20T22:00:00Z")])).toEqual([
      { key: "r2", text: "Round 2 can't start before Round 1: earlier rounds go first." },
    ]);
    expect(outOfOrder([g(1, "2027-04-20T22:00:00Z"), g(2, "2027-04-20T22:00:00Z")])).toEqual([]);
  });

  it("shares the courts between brackets on one night", () => {
    const bracket = (key: string, from: number, sets: number) => ({
      ...config[1],
      key,
      name: key,
      size: 5,
      seeds: seeds(from, from + 4),
      format: { all: { kind: "best_of" as const, sets } },
      schedule: { dates: ["2027-04-20"], startTime: "08:00", minutesPerSet: 20 },
    });
    for (const courts of [["c1"], ["c1", "c2"], ["c1", "c2", "c3"]])
      for (const sets of [1, 3]) {
        const cfg = parsePlayoffs([bracket("gold", 1, 3), bracket("silver", 6, sets)]);
        const placed = placedMatches(asSaved(buildSeasonPlayoffs(cfg, courts).matches, zone), cfg, names);
        expect(doubleBooked(placed)).toEqual([]);
        expect(outOfOrder(placed)).toEqual([]);
      }
  });

  it("says when two games share a venue and time", () => {
    const finals = matches.filter((m) => m.bracket === "finals" && m.round === 1);
    const at = asSaved(finals, zone)[0].starts_at!;
    const both = doubleBooked(put(finals[1].key, at, finals[0].court_id!));
    expect(both.map((x) => x.key).sort()).toEqual(finals.map((m) => m.key).sort());
    const cancelled = asSaved(matches, zone).map((r) => ({ ...r, court_id: "c1", starts_at: at, status: "cancelled" }));
    expect(doubleBooked(placedMatches(cancelled, config, names))).toEqual([]);
  });
});

describe("after the regular season", () => {
  const slots = [
    { weekday: null, starts_at: "17:00:00" },
    { weekday: null, starts_at: "18:00:00" },
  ];
  const at = (iso: string, more = {}) => ({ starts_at: iso, status: "scheduled", ...more });

  it("is when the last game is over; exhibitions and games that are off don't count", () => {
    const end = regularEnd(
      [
        at("2026-12-23T22:00:00Z"),
        at("2026-12-23T23:00:00Z"),
        at("2026-12-24T03:00:00Z", { exhibition: true }),
        at("2026-12-30T23:00:00Z", { status: "cancelled" }),
      ],
      ["2026-12-30"],
      slots,
      "America/New_York",
    )!;
    expect(end).toMatchObject({ date: "2026-12-23", time: "19:00" });
    expect(end.text).toBe("Playoffs start after the last regular-season game, which ends about 7:00 PM on Wed Dec 23.");
    expect([beforeEnd("2026-12-23", "18:30", end), beforeEnd("2026-12-23", "19:00", end), beforeEnd("2026-12-22", "20:00", end)]).toEqual([
      true,
      false,
      true,
    ]);
    const game = (startsAt: string) => ({ key: "a", name: "Final", startsAt }) as PlacedMatch;
    expect(tooEarly([game("2026-12-23T23:30:00Z")], end, "America/New_York")).toHaveLength(1);
    expect(tooEarly([game("2026-12-24T00:00:00Z")], end, "America/New_York")).toEqual([]);
  });

  it("goes by the last night's last time before there are games", () => {
    expect(regularEnd([], ["2026-12-16", "2026-12-23"], slots, "America/New_York")).toMatchObject({ date: "2026-12-23", time: "19:00" });
    expect(regularEnd([], [], slots, "America/New_York")).toBeNull();
  });
});
