import { describe, expect, it } from "vitest";
import {
  buildNights,
  checkGames,
  DEFAULT_SETTINGS,
  dropChangedIds,
  generate,
  improve,
  issuesOf,
  planSeason,
  readSettings,
  reportOf,
  savedGames,
  saveRows,
  unevenLine,
  type Game,
  type Night,
  type NightRows,
  type Setup,
} from "./season-build";

const venues = [
  {
    id: "gym",
    name: "Harbor Gym",
    courts: [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Court 2" },
    ],
  },
  { id: "park", name: "Pine Park", nickname: "Pine", courts: [] },
];
const night = (i: number, times = ["18:30", "20:00"], places = 2): Night => ({
  dayId: `d${i}`,
  date: new Date(Date.UTC(2027, 0, 5 + 7 * i)).toISOString().slice(0, 10),
  slots: times.map((time) => ({ id: `s${time}`, time })),
  places: Array.from({ length: places }, (_, c) => ({ key: `c${c + 1}`, courtId: `c${c + 1}`, label: `Court ${c + 1}` })),
});
const setup = (n: number, nights: Night[], divisions = 0): Setup => ({
  teams: Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Team ${i}`, division: divisions ? `div${i % divisions}` : null })),
  hasDivisions: divisions > 0,
  nights,
  apart: [],
  requests: [],
});
const run = (s: Setup, settings = DEFAULT_SETTINGS, locked: Game[] = []) => {
  let games: Game[] = [];
  generate(s, settings, locked, "low", (g) => (games = g ?? games));
  return games;
};
/** Every game is at a time and place its night has, and nothing is double-booked. */
const valid = (s: Setup, games: Game[]) => {
  expect(() => checkGames(s, games)).not.toThrow();
  expect(issuesOf(s, games).filter((i) => i.kind === "team_twice_in_round")).toEqual([]);
};

describe("buildNights", () => {
  const rows: NightRows = {
    days: [
      { id: "tue", plays_on: "2027-01-05" },
      { id: "thu", plays_on: "2027-01-07" },
    ],
    slots: [
      { id: "b", starts_at: "20:00:00", weekday: null },
      { id: "a", starts_at: "18:30:00", weekday: null },
      { id: "t", starts_at: "19:00:00", weekday: 4 },
    ],
    eventVenues: [
      { venue_id: "gym", weekday: null, sort_order: 1 },
      { venue_id: "park", weekday: 4, sort_order: 1 },
    ],
    eventCourts: [
      { court_id: "c2", weekday: null, sort_order: 2 },
      { court_id: "c1", weekday: null, sort_order: 1 },
    ],
    venues,
  };

  it("gives a day with its own rows those, and the rest the season's", () => {
    const [tue, thu] = buildNights(rows);
    expect(tue.slots.map((s) => s.id)).toEqual(["a", "b"]);
    expect(tue.places.map((p) => p.key)).toEqual(["c1", "c2"]);
    expect(thu.slots.map((s) => s.id)).toEqual(["t"]);
    expect(thu.places).toEqual([{ key: "park:park", courtId: null, label: "Pine" }]);
  });

  it("puts a saved park game back on the park", () => {
    const s = setup(2, buildNights(rows));
    const [g] = savedGames(s, [{ day_id: "thu", slot_id: "t", court_id: null, home_team_id: "t0", away_team_id: "t1" }]);
    expect(g.place).toBe("park:park");
  });
});

describe("generate", { timeout: 30_000 }, () => {
  const nights = Array.from({ length: 14 }, (_, i) => night(i));

  it("fills every night for 8 teams", () => {
    const s = setup(8, nights);
    const games = run(s);
    expect(games).toHaveLength(56);
    valid(s, games);
    expect(reportOf(s, games).every((r) => r.played === 14 && r.byes === 0)).toBe(true);
  });

  it("uses each day's own times", () => {
    const s = setup(
      8,
      nights.map((n, i) => (i % 2 ? night(i, ["19:00", "20:15"]) : n)),
    );
    const games = run(s);
    expect(planSeason(s, DEFAULT_SETTINGS).shape).toEqual({ slots: 2, courts: 2 });
    valid(s, games);
  });

  it("places night by night when the days' shapes differ", () => {
    const s = setup(
      8,
      nights.map((n, i) => (i % 2 ? night(i, ["19:00"], 4) : n)),
    );
    expect(planSeason(s, DEFAULT_SETTINGS).shape).toBeNull();
    const games = run(s);
    expect(games).toHaveLength(56);
    valid(s, games);
  });

  it("keeps divisions to themselves while they share the courts", () => {
    const s = setup(8, nights, 2);
    const games = run(s);
    expect(games).toHaveLength(56);
    valid(s, games);
  });

  it("repeats week 1 in the final week when placing night by night", () => {
    const s = setup(8, nights, 2);
    const games = run(s, { ...DEFAULT_SETTINGS, mirror: true });
    const pairs = (d: string) =>
      games
        .filter((g) => g.night === d)
        .map((g) => [g.home, g.away].sort().join())
        .sort();
    expect(pairs("d13")).toEqual(pairs("d0"));
  });

  it("has byes when there isn't room for everyone", () => {
    const s = setup(10, nights);
    const games = run(s);
    expect(games).toHaveLength(56);
    valid(s, games);
  });

  it("uses only as many nights as the meetings need", () => {
    const s = setup(8, nights);
    expect(run(s, { ...DEFAULT_SETTINGS, meetings: 1 })).toHaveLength(28);
  });

  it("says what's missing", () => {
    expect(planSeason(setup(1, []), DEFAULT_SETTINGS).problems.map((p) => p.page)).toEqual(["teams", "settings"]);
    const tooMany = planSeason(setup(8, nights), { ...DEFAULT_SETTINGS, meetings: 3 });
    expect(tooMany).toMatchObject({ needed: 84, room: 56 });
    expect(tooMany.problems).toHaveLength(1);
  });
});

describe("improve", () => {
  const nights = Array.from({ length: 7 }, (_, i) => night(i));
  it.each([0, 2])("keeps locked games (%i divisions)", (divisions) => {
    const s = setup(8, nights, divisions);
    const games = run(s).map((g, i) => (i === 5 ? { ...g, locked: true } : g));
    let out: Game[] = [];
    improve(s, DEFAULT_SETTINGS, games, "low", (g) => (out = g ?? out));
    expect(out.filter((g) => g.locked)).toEqual([games[5]]);
    valid(s, out);
  });
});

describe("improve after a swap across nights", () => {
  it("moves times and courts when the solver can't start from it", () => {
    const s = setup(
      8,
      Array.from({ length: 7 }, (_, i) => night(i)),
    );
    const games = run(s);
    const [a, b] = [games[0], games[4]];
    games[0] = { ...a, night: b.night };
    games[4] = { ...b, night: a.night };
    let out: Game[] = [];
    expect(improve(s, DEFAULT_SETTINGS, games, "low", (g) => (out = g ?? out))).toBe(false);
    expect(out).toHaveLength(28);
  });
});

describe("saving", () => {
  const s = setup(4, [night(0), { ...night(10), dayId: "spring" }]);
  const game: Game = { night: "d0", slot: "s18:30", place: "c1", home: "t0", away: "t1" };

  it("turns local times into instants across daylight saving", () => {
    const rows = saveRows(s, [game, { ...game, night: "spring" }], "America/New_York");
    expect(rows.map((r) => r.starts_at)).toEqual(["2027-01-05T23:30:00.000Z", "2027-03-16T22:30:00.000Z"]);
    expect(rows.map((r) => r.round)).toEqual([1, 2]);
  });

  it("refuses ids from elsewhere and double-booked courts", () => {
    expect(() => checkGames(s, [{ ...game, slot: "nope" }])).toThrow("needs a time");
    expect(() => checkGames(s, [{ ...game, place: "c9" }])).toThrow("needs a court");
    expect(() => checkGames(s, [{ ...game, away: "other" }])).toThrow("isn't in this season");
    expect(() => checkGames(s, [game, { ...game, home: "t2", away: "t3" }])).toThrow("same court");
  });

  it("reads stored settings, ignoring junk", () => {
    expect(readSettings({ meetings: 99, rules: "x" })).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({ meetings: 2, rules: ["home_away"] }).rules[0]).toBe("home_away");
  });
});

describe("nights of different sizes", { timeout: 30_000 }, () => {
  const big = Array.from({ length: 7 }, (_, i) => night(i));
  const once = { ...DEFAULT_SETTINGS, meetings: 1 };

  it("fills the big nights when one night is small", () => {
    const s = setup(8, [...big, night(7, ["18:30"], 1)]);
    expect(planSeason(s, DEFAULT_SETTINGS)).toMatchObject({ needed: 29, room: 29, problems: [] });
    const games = run(s);
    expect(games).toHaveLength(29);
    expect(games.filter((g) => g.night === "d0")).toHaveLength(4);
    valid(s, games);
  });

  it("counts only the nights a single round robin uses", () => {
    const s = setup(8, [...big, night(7, ["18:30"], 1)]);
    expect(planSeason(s, once)).toMatchObject({ weeks: 7, needed: 28, problems: [] });
    expect(run(s, once)).toHaveLength(28);
  });

  it("uses every spot when the shapes share none", () => {
    const nights = Array.from({ length: 12 }, (_, i) =>
      i % 2 ? night(i, ["18:00", "19:00", "20:00", "21:00"], 1) : night(i, ["18:30"], 4),
    );
    const s = setup(10, nights);
    const games = run(s);
    expect(games).toHaveLength(48);
    valid(s, games);
  });

  it("plays each pair exactly once when a night can't be filled evenly", () => {
    const s = setup(
      8,
      Array.from({ length: 12 }, (_, i) => night(i, ["18:30"], 3)),
    );
    const games = run(s, once);
    expect(games).toHaveLength(28);
    expect(new Set(games.map((g) => [g.home, g.away].sort().join())).size).toBe(28);
    valid(s, games);
  });

  it("says before generating that week 1 can't repeat when teams sit out", () => {
    const s = setup(10, big);
    expect(planSeason(s, { ...DEFAULT_SETTINGS, mirror: true }).problems[0].text).toMatch("can't be used");
  });

  it("says who plays a different number", () => {
    const s = setup(3, [night(0)]);
    const g = (home: string, away: string): Game => ({ night: "d0", slot: "s18:30", place: "c1", home, away });
    expect(unevenLine(s, [g("t0", "t1"), g("t0", "t2")])).toBe("Team 0 plays 2, everyone else 1.");
    expect(unevenLine(s, [g("t0", "t1"), g("t1", "t2"), g("t0", "t2")])).toBeNull();
  });
});

describe("fallback improve", () => {
  it("doesn't leave a team in two games at once", () => {
    const s = setup(
      8,
      Array.from({ length: 7 }, (_, i) => night(i)),
      2,
    );
    const games = run(s);
    // Swapping across nights gives some teams two games on a night
    const [a, b] = [games[0], games[4]];
    games[0] = { ...a, night: b.night };
    games[4] = { ...b, night: a.night };
    let out: Game[] = [];
    improve(s, DEFAULT_SETTINGS, games, "low", (g) => (out = g ?? out));
    expect(issuesOf(s, out).filter((i) => i.level === "error")).toEqual([]);
  });
});

describe("clashes shown on the page", () => {
  it("flags a game with no time, and one across divisions", () => {
    const s = setup(4, [night(0)], 2);
    const games: Game[] = [{ night: "d0", slot: "", place: "c1", home: "t0", away: "t1" }];
    expect(issuesOf(s, games).map((i) => i.kind)).toEqual(["unplaced", "divisions"]);
  });
});

describe("parks", () => {
  const park = (id: string) => ({ key: `park:${id}`, courtId: null, label: id });
  const s = setup(4, [{ ...night(0), places: [park("oak"), park("elm")] }]);

  it("reopens a game at its own park, saves it, and treats two parks as two places", () => {
    const row = { day_id: "d0", slot_id: "s18:30", court_id: null, home_team_id: "t0", away_team_id: "t1" };
    const games = savedGames(s, [
      { ...row, venue_id: "elm" },
      { ...row, venue_id: "oak", home_team_id: "t2", away_team_id: "t3" },
    ]);
    expect(games.map((g) => g.place).sort()).toEqual(["park:elm", "park:oak"]);
    expect(
      saveRows(s, games, "UTC")
        .map((r) => r.venue_id)
        .sort(),
    ).toEqual(["elm", "oak"]);
    expect(issuesOf(s, games)).toEqual([]);
  });
});

describe("which saved game a game is", () => {
  const s = setup(
    8,
    Array.from({ length: 7 }, (_, i) => night(i)),
  );
  it.each([0, 2])("improve keeps each game's id with its two teams (%i divisions)", { timeout: 30_000 }, (divisions) => {
    const d = setup(8, s.nights, divisions);
    const games = run(d).map((g, i) => ({ ...g, id: `m${i}` }));
    let out: Game[] = [];
    improve(d, DEFAULT_SETTINGS, games, "low", (g) => (out = g ?? out));
    const teams = (list: Game[]) => list.map((g) => `${g.id} ${[g.home, g.away].sort().join()}`).sort();
    expect(teams(out)).toEqual(teams(games));
  });

  it("keeps the id through a flip and a move, and drops it for other teams", () => {
    const g: Game = { id: "m1", night: "d0", slot: "s18:30", place: "c1", home: "t0", away: "t1" };
    expect(dropChangedIds([g], [{ ...g, home: "t1", away: "t0", night: "d1" }])[0].id).toBe("m1");
    expect(dropChangedIds([g], [{ ...g, away: "t2" }])[0].id).toBeUndefined();
  });
});
