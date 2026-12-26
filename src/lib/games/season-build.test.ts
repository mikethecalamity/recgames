import { SEASONS } from "./season-mix.testdata";
import { describe, expect, it } from "vitest";
import {
  buildNights,
  checkGames,
  DEFAULT_SETTINGS,
  dropChangedIds,
  generate,
  improve,
  issuesOf,
  conflictPair,
  meetingsLine,
  nextGame,
  planSeason,
  readSettings,
  rulesInUse,
  runSeconds,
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
const setup = (n: number, nights: Night[]): Setup => ({
  teams: Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Team ${i}` })),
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
    expect(thu.places).toMatchObject([{ key: "park:park", courtId: null, label: "Pine" }]);
  });

  it("puts a saved park game back on the park", () => {
    const s = setup(2, buildNights(rows));
    const [g] = savedGames(s, [{ day_id: "thu", slot_id: "t", court_id: null, home_team_id: "t0", away_team_id: "t1" }]);
    expect(g.place).toBe("park:park");
  });
});

describe("rulesInUse", () => {
  const weeks = (n: number, ...a: [string[]?, number?]) => Array.from({ length: n }, (_, i) => night(i, ...a));
  const shown = (s: Setup, settings = DEFAULT_SETTINGS) => rulesInUse(s, settings, planSeason(s, settings));
  const BYES = ["bye_balance", "bye_b2b", "bye_halves", "bye_spacing"];

  it("leaves out byes when everyone plays every week", () => {
    expect(shown(setup(8, weeks(14)))).toEqual(["no_rematch_b2b", "time_split", "court_split"]);
    expect(shown(setup(8, weeks(7)))).toEqual(["time_split", "court_split"]);
    // An odd team out, and more teams than spots
    for (const n of [7, 10]) expect(shown(setup(n, weeks(14)))).toEqual(["no_rematch_b2b", ...BYES, "time_split", "court_split"]);
    // One short week
    expect(shown(setup(8, [...weeks(13), night(13, ["18:30"])]))).toEqual(expect.arrayContaining(BYES));
  });

  it("leaves out times or venues when there's one", () => {
    expect(shown(setup(8, weeks(7, ["18:30"], 4)))).toEqual(["court_split"]);
    expect(shown(setup(8, weeks(7, ["18:00", "19:00", "20:00", "21:00"], 1)))).toEqual(["time_split"]);
  });

  it("counts byes by the week with several nights in one", () => {
    const twice = weeks(12).map((x, i) => ({
      ...x,
      date: new Date(Date.UTC(2027, 0, 5 + 7 * (i >> 1) + 2 * (i % 2))).toISOString().slice(0, 10),
    }));
    // 8 spots a night, two nights a week: 16 teams play once a week, 18 can't all play
    expect(shown(setup(16, twice))).toEqual(["day_split", "time_split", "court_split"]);
    expect(shown(setup(18, twice))).toEqual([...BYES, "day_split", "time_split", "court_split"]);
  });

  it("lists conflicts and requests once there are some, in the admin's order", () => {
    const s: Setup = {
      ...setup(8, weeks(7)),
      apart: [["t0", "t1"]],
      requests: [
        { team: "t2", kind: "late", date: null, priority: 1 },
        { team: "t3", kind: "early", date: "2027-01-12", priority: 1 },
        { team: "t4", kind: "bye", date: "2027-01-12", priority: 1 },
      ],
    };
    expect(shown(s, { ...DEFAULT_SETTINGS, rules: [...DEFAULT_SETTINGS.rules].reverse() })).toEqual([
      ...["season_requests", "dated_requests", "keep_apart", "court_split", "time_split"],
    ]);
    expect(shown({ ...s, ...setup(9, s.nights), requests: s.requests })).toContain("bye_requests");
  });

  it("shows everything that could matter until the season is set up", () => {
    expect(shown(setup(8, []))).toEqual(DEFAULT_SETTINGS.rules.filter((r) => r !== "day_split"));
  });
});

describe("generate", { timeout: 30_000 }, () => {
  const nights = Array.from({ length: 14 }, (_, i) => night(i));

  it("fills every night for 8 teams", () => {
    const s = setup(8, nights);
    const games = run(s);
    expect(games).toHaveLength(56);
    expect(issuesOf(s, games).filter((i) => i.kind === "kept_apart")).toEqual([]);
    valid(s, games);
    expect(reportOf(s, games).every((r) => r.played === 14 && r.byes === 0)).toBe(true);
  });

  it("knows it can't do better with one time", () => {
    const s = setup(
      8,
      nights.slice(0, 7).map((_, i) => night(i, ["18:30"], 4)),
    );
    let clock = 0;
    let games: Game[] = [];
    // Repeating the only time isn't held against it, so it can finish before its time is up
    const ended = generate(s, DEFAULT_SETTINGS, [], "low", (g) => (games = g ?? games), { ms: 600_000, now: () => (clock += 1) });
    expect(ended).toBe("best");
    valid(s, games);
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
    expect(issuesOf(s, games).filter((i) => i.kind === "kept_apart")).toEqual([]);
    valid(s, games);
  });

  it("has byes when there isn't room for everyone", () => {
    const s = setup(10, nights);
    const games = run(s);
    expect(games).toHaveLength(56);
    expect(issuesOf(s, games).filter((i) => i.kind === "kept_apart")).toEqual([]);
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
  it("keeps locked games", { timeout: 30_000 }, () => {
    const s = setup(8, nights);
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
    expect(improve(s, DEFAULT_SETTINGS, games, "low", (g) => (out = g ?? out))).toBe("timesOnly");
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
    expect(() => checkGames(s, [{ ...game, place: "c9" }])).toThrow("needs a venue");
    expect(() => checkGames(s, [{ ...game, away: "other" }])).toThrow("isn't in this season");
    expect(() => checkGames(s, [game, { ...game, home: "t2", away: "t3" }])).toThrow("same venue");
  });

  it("keeps an exhibition marked and locked, saved or not, through a save and Improve", () => {
    const [saved] = savedGames(s, [
      { id: "m1", day_id: "d0", slot_id: "s18:30", court_id: "c1", home_team_id: "t0", away_team_id: "t1", exhibition: true },
    ]);
    expect(saved).toMatchObject({ exhibition: true, locked: true });
    const checked = checkGames(s, [{ ...game, exhibition: true, locked: false }]);
    expect(checked[0]).toMatchObject({ exhibition: true, locked: true });
    expect(saveRows(s, [...checked, { ...game, night: "spring" }], "UTC").map((r) => r.exhibition)).toEqual([true, false]);
    for (const own of [saved, checked[0]]) {
      let best: Game[] = [];
      improve(s, DEFAULT_SETTINGS, [own, { ...game, night: "spring" }], "low", (g) => (best = g ?? best));
      expect(best.map((g) => [g.night, !!g.exhibition])).toEqual([
        ["d0", true],
        ["spring", false],
      ]);
    }
  });

  it("reads stored settings, ignoring junk", () => {
    expect(readSettings({ meetings: 99, rules: "x" })).toEqual(DEFAULT_SETTINGS);
    expect(readSettings({ meetings: 2, rules: ["court_split"] }).rules[0]).toBe("court_split");
    // Orders saved when repeats were on the list: the old default becomes today's, an admin's own stays
    const old = ["no_rematch_b2b", "bye_balance", "bye_b2b", "bye_requests", "bye_halves", "bye_spacing", "day_split", "time_split"];
    const rest = ["court_split", "keep_apart", "time_streaks", "time_b2b", "court_streaks", "court_b2b", "home_away"];
    const requests = ["dated_requests", "season_requests"];
    expect(readSettings({ rules: [...old, ...rest, ...requests] }).rules).toEqual(DEFAULT_SETTINGS.rules);
    const own = readSettings({ rules: ["keep_apart", ...old, ...rest.filter((r) => r !== "keep_apart"), ...requests] }).rules;
    expect(own).toHaveLength(DEFAULT_SETTINGS.rules.length);
    expect(own.slice(0, 5)).toEqual(["keep_apart", "no_rematch_b2b", "bye_balance", "bye_b2b", "bye_requests"]);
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
  it("flags a game with no time", () => {
    const s = setup(4, [night(0)]);
    const games: Game[] = [{ night: "d0", slot: "", place: "c1", home: "t0", away: "t1" }];
    expect(issuesOf(s, games).map((i) => i.kind)).toEqual(["unplaced"]);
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
  it("improve keeps each game's id with its two teams", { timeout: 30_000 }, () => {
    const d = setup(8, s.nights);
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

describe("games added by hand, then generated around", { timeout: 60_000 }, () => {
  const nights = (n: number) => Array.from({ length: n }, (_, i) => night(i));
  const game = (d: number, time: string, court: number, home: number, away: number): Game => ({
    night: `d${d}`,
    slot: `s${time}`,
    place: `c${court}`,
    home: `t${home}`,
    away: `t${away}`,
    locked: true,
  });
  const week1 = [game(0, "18:30", 1, 0, 1), game(0, "18:30", 2, 2, 3), game(0, "20:00", 1, 4, 5), game(0, "20:00", 2, 6, 7)];
  const has = (games: Game[], g: Game) =>
    games.some((x) => x.night === g.night && x.slot === g.slot && x.place === g.place && x.home === g.home && x.away === g.away);
  const flip = (g: Game, last: number): Game => ({
    ...g,
    night: `d${last}`,
    slot: g.slot === "s18:30" ? "s20:00" : "s18:30",
    place: g.place === "c1" ? "c2" : "c1",
    home: g.away,
    away: g.home,
  });

  it.each([12, 14])("keeps week 1 and the final week entered by hand (%i weeks)", (weeks) => {
    const s = setup(8, nights(weeks));
    const locked = [...week1.map((g, i) => ({ ...g, id: `m${i}` })), ...week1.map((g) => flip(g, weeks - 1))];
    const games = run(s, DEFAULT_SETTINGS, locked);
    expect(games).toHaveLength(weeks * 4);
    for (const g of locked) expect(games).toContainEqual(g);
    valid(s, games);
  });

  it("fills in around week 1 and its flip in the final week", () => {
    const s = setup(8, nights(14));
    const locked = [...week1, ...week1.map((g) => flip(g, 13))];
    const games = run(s, DEFAULT_SETTINGS, locked);
    expect(games).toHaveLength(56);
    for (const g of locked) expect(has(games, g)).toBe(true);
    valid(s, games);
  });

  it("fills in around a partly locked night, with sit-outs for lack of room too", () => {
    for (const teams of [8, 10]) {
      const s = setup(teams, nights(12));
      const locked = [game(3, "18:30", 1, 0, 1), game(3, "20:00", 2, 2, 3)];
      const games = run(s, DEFAULT_SETTINGS, locked);
      expect(games).toHaveLength(48);
      for (const g of locked) expect(games).toContainEqual(g);
      valid(s, games);
    }
  });

  it("says why when locked games can't stand", () => {
    const s = setup(8, nights(12));
    expect(() => run(s, DEFAULT_SETTINGS, [game(0, "18:30", 1, 0, 1), game(3, "18:30", 1, 1, 0)])).toThrow("locked twice in weeks 1–7");
    expect(() => run(s, DEFAULT_SETTINGS, [game(0, "18:30", 1, 0, 1), game(0, "20:00", 1, 0, 2)])).toThrow("share a team");
    // Week 1 forces 6 v 7, which is also locked in week 2: no round robin holds both
    const impossible = [game(0, "18:30", 1, 0, 1), game(0, "18:30", 2, 2, 3), game(0, "20:00", 1, 4, 5), game(1, "18:30", 1, 6, 7)];
    expect(() => run(s, DEFAULT_SETTINGS, impossible)).toThrow("Couldn't keep every locked game");
  });

  it("states how often teams meet", () => {
    const line = (n: number, weeks: number) => meetingsLine(planSeason(setup(n, nights(weeks)), DEFAULT_SETTINGS));
    expect(line(8, 12)).toBe("12 weeks: each team plays 5 teams twice and 2 teams once.");
    expect(line(8, 14)).toBe("14 weeks: each team plays every other team twice.");
    expect(line(8, 5)).toBe("5 weeks: each team plays 5 teams once and misses 2 teams.");
    expect(line(7, 12)).toMatch("every pair of teams meets once or twice");
    const s = setup(8, nights(12));
    expect(planSeason(s, DEFAULT_SETTINGS).problems).toEqual([]);
    expect(issuesOf(s, run(s)).filter((i) => i.level === "error")).toEqual([]);
  });

  it("offers the next open spot and teams not yet playing", () => {
    const s = setup(8, nights(2));
    expect(nextGame(s, [])).toEqual(game(0, "18:30", 1, 0, 1));
    expect(nextGame(s, week1.slice(0, 1))).toEqual(game(0, "18:30", 2, 2, 3));
    expect(nextGame(s, week1, "d0")).toMatchObject({ night: "d1", place: "c1" });
  });
});

describe("team conflicts", { timeout: 60_000 }, () => {
  const s = {
    ...setup(
      8,
      Array.from({ length: 14 }, (_, i) => night(i)),
    ),
    apart: [["t0", "t1"]] as [string, string][],
  };

  it("keeps the two apart all season", () => {
    const games = run(s);
    expect(games).toHaveLength(56);
    expect(issuesOf(s, games).filter((i) => i.kind === "kept_apart")).toEqual([]);
    for (const n of s.nights) {
      for (const slot of n.slots) {
        const at = games.filter((g) => g.night === n.dayId && g.slot === slot.id);
        const playing = (id: string) => at.find((g) => g.home === id || g.away === id);
        const a = playing("t0");
        const b = playing("t1");
        if (a && b) expect(a).toBe(b);
      }
    }
  });

  it("flags a hand-made clash", () => {
    const game = (place: string, home: string, away: string): Game => ({ night: "d0", slot: "s18:30", place, home, away });
    const clash = issuesOf(s, [game("c1", "t0", "t2"), game("c2", "t1", "t3")]);
    expect(clash.length).toBeGreaterThan(0);
    // Improve can fix it unless both games are locked
    const stuck = (...locked: boolean[]) =>
      issuesOf(s, [
        { ...game("c1", "t0", "t2"), locked: locked[0] },
        { ...game("c2", "t1", "t3"), locked: locked[1] },
      ]).find((i) => i.kind === "kept_apart")!.stuck;
    expect([stuck(false, false), stuck(true, false), stuck(true, true)]).toEqual([false, false, true]);
    // Playing each other is allowed
    expect(issuesOf(s, [game("c1", "t0", "t1")])).toEqual([]);
    expect(issuesOf({ ...s, apart: [] }, [game("c1", "t0", "t2"), game("c2", "t1", "t3")])).toEqual([]);
  });

  it("takes only two different teams of the season, smaller id first", () => {
    expect(conflictPair(["a", "b"], "B", "a")).toEqual(["a", "b"]);
    expect(conflictPair(["a", "b"], "a", "a")).toBeNull();
    expect(conflictPair(["a", "b"], "a", "z")).toBeNull();
    expect(conflictPair(["a", "b"], 1, "b")).toBeNull();
  });
});

describe("searching for a set time", { timeout: 60_000 }, () => {
  const s = setup(
    8,
    Array.from({ length: 10 }, (_, i) => night(i)),
  );
  /** Each look at the clock is a second later */
  const clock = (ms: number) => {
    let t = 0;
    return { ms, now: () => (t += 1000), read: () => t };
  };

  it("keeps trying until the time is up, and only ever reports better", () => {
    const time = clock(12_000);
    let reports = 0;
    let games: Game[] = [];
    generate(s, DEFAULT_SETTINGS, [], "low", (g) => g && (reports++, (games = g)), time);
    expect(reports).toBeGreaterThan(1);
    expect(time.read()).toBeGreaterThan(9_000);
    expect(time.read()).toBeLessThan(18_000);
    valid(s, games);
    const better = clock(8_000);
    improve(s, DEFAULT_SETTINGS, games, "low", (g) => (games = g ?? games), 1, better);
    expect(better.read()).toBeLessThan(14_000);
    valid(s, games);
  });

  it("shows a schedule first even with nothing to draft from", () => {
    const steps: number[] = [];
    const g0 = s.nights[0];
    const [home, away] = s.teams.map((t) => t.id);
    const lock = { night: g0.dayId, slot: g0.slots[0].id, place: g0.places[0].key, home, away, locked: true };
    generate(s, DEFAULT_SETTINGS, [lock], "low", (g) => g && steps.push(g.length), clock(1_000));
    expect(steps[0]).toBe(40);
  });
});

describe("runSeconds", () => {
  const plan = (weeks: number, perNight: number) => ({ weeks, perNight }) as unknown as Parameters<typeof runSeconds>[0];
  it("gives more games more time, within limits, and locked games none", () => {
    expect(runSeconds(plan(14, 4), 0)).toBeGreaterThan(runSeconds(plan(10, 4), 0));
    expect(runSeconds(plan(14, 4), 0)).toBeGreaterThan(runSeconds(plan(14, 4), 20));
    expect(runSeconds(plan(2, 1), 0)).toBe(20);
    expect(runSeconds(plan(2, 1), 5)).toBe(20);
    expect(runSeconds(plan(52, 20), 0)).toBe(360);
  });
  it("counts every night of the week", () => {
    const twice = SEASONS.find((s) => s.name === "8 teams, 2 nights a week, 7 weeks")!;
    const p = planSeason(twice.setup, twice.settings);
    expect(runSeconds(p, 0)).toBe(5 * Math.round((2 * p.needed) / 5));
    expect(p.needed).toBeGreaterThan(7 * 4);
  });
});
