// Many kinds of seasons, and a count of how good a schedule is that shares nothing with the generator. For tests and timing.
import { addDays } from "./dates";
import { expect } from "vitest";
import { DEFAULT_SETTINGS, generate, improve, issuesOf, type Game, type Night, type Settings, type Setup } from "./season-build";

export interface Season {
  name: string;
  setup: Setup;
  settings: Settings;
  locked: Game[];
}
interface Shape {
  teams: number;
  times: number;
  courts: number;
  weeks: number;
  divisions?: number;
  /** Days after the week's first night */
  days?: number[];
  apart?: [number, number][];
  requests?: Setup["requests"];
  settings?: Partial<Settings>;
  /** Changes one night, by its place in the season */
  night?: (n: Night, i: number) => Night;
  locked?: Game[];
}

const START = "2026-09-07";
const time = (i: number) => `${18 + i}:00`;
export const lock = (night: number, slot: number, court: number, home: number, away: number, more?: Partial<Game>): Game => ({
  ...{ night: `d${night}`, slot: `s${slot}`, place: `c${court}`, home: `t${home}`, away: `t${away}`, locked: true },
  ...more,
});

const season = (name: string, o: Shape): Season => ({
  name,
  settings: { ...DEFAULT_SETTINGS, ...o.settings },
  locked: o.locked ?? [],
  setup: {
    teams: Array.from({ length: o.teams }, (_, i) => ({
      id: `t${i}`,
      name: `Otter ${i}`,
      division: o.divisions ? `v${i % o.divisions}` : null,
    })),
    hasDivisions: !!o.divisions,
    nights: Array.from({ length: o.weeks }, (_, w) => (o.days ?? [0]).map((d) => addDays(START, 7 * w + d)))
      .flat()
      .map((date, i) => {
        const night: Night = {
          dayId: `d${i}`,
          date,
          slots: Array.from({ length: o.times }, (_, s) => ({ id: `s${s}`, time: time(s) })),
          places: Array.from({ length: o.courts }, (_, c) => ({ key: `c${c}`, courtId: `c${c}`, label: `Court ${c + 1}` })),
        };
        return o.night ? o.night(night, i) : night;
      }),
    apart: (o.apart ?? []).map(([a, b]) => [`t${a}`, `t${b}`]),
    requests: o.requests ?? [],
  },
});

const firstWeek = [lock(0, 0, 0, 0, 1), lock(0, 0, 1, 2, 3), lock(0, 1, 0, 4, 5), lock(0, 1, 1, 6, 7)];
const lastWeek = [lock(13, 0, 0, 7, 6), lock(13, 0, 1, 5, 4), lock(13, 1, 0, 3, 2), lock(13, 1, 1, 1, 0)];
const twoByTwo = { teams: 8, times: 2, courts: 2 };

export const SEASONS: Season[] = [
  season("8 teams, 14 weeks, first and last locked", { ...twoByTwo, weeks: 14, locked: [...firstWeek, ...lastWeek], apart: [[1, 4]] }),
  season("8 teams, 14 weeks", { ...twoByTwo, weeks: 14 }),
  season("8 teams, 10 weeks", { ...twoByTwo, weeks: 10 }),
  season("8 teams, 9 weeks", { ...twoByTwo, weeks: 9 }),
  season("8 teams, 14 weeks, requests", {
    ...twoByTwo,
    weeks: 14,
    requests: [
      { team: "t2", kind: "early", date: addDays(START, 21), priority: 1 },
      { team: "t5", kind: "late", date: addDays(START, 35), priority: 2 },
    ],
  }),
  season("4 teams, 6 weeks, 1 court", { teams: 4, times: 2, courts: 1, weeks: 6 }),
  season("5 teams, 10 weeks", { teams: 5, times: 2, courts: 1, weeks: 10 }),
  season("6 teams, 10 weeks, 3 times", { teams: 6, times: 3, courts: 1, weeks: 10 }),
  season("6 teams, 12 weeks, 3 courts", { teams: 6, times: 1, courts: 3, weeks: 12 }),
  season("7 teams, 14 weeks", { teams: 7, times: 2, courts: 2, weeks: 14 }),
  season("9 teams, 12 weeks", { teams: 9, times: 2, courts: 2, weeks: 12 }),
  season("10 teams, 14 weeks, room for 8", { teams: 10, times: 2, courts: 2, weeks: 14 }),
  season("12 teams, 12 weeks, 3 times", { teams: 12, times: 3, courts: 2, weeks: 12, apart: [[0, 5]] }),
  season("12 teams, 11 weeks, 3 courts", { teams: 12, times: 2, courts: 3, weeks: 11 }),
  season("12 teams, 10 weeks, first night locked", {
    ...{ teams: 12, times: 3, courts: 2, weeks: 10 },
    locked: Array.from({ length: 6 }, (_, i) => lock(0, i >> 1, i & 1, 2 * i, 2 * i + 1)),
  }),
  season("16 teams, 15 weeks", { teams: 16, times: 4, courts: 2, weeks: 15 }),
  season("20 teams, 12 weeks", { teams: 20, times: 5, courts: 2, weeks: 12 }),
  season("24 teams, 10 weeks", { teams: 24, times: 4, courts: 3, weeks: 10 }),
  season("16 teams, 2 divisions, 10 weeks", { teams: 16, times: 4, courts: 2, weeks: 10, divisions: 2 }),
  season("30 teams, 3 divisions, 9 weeks", { teams: 30, times: 5, courts: 3, weeks: 9, divisions: 3 }),
  season("8 teams, 2 nights a week, 7 weeks", { ...twoByTwo, weeks: 7, days: [0, 2] }),
  season("12 teams, 2 nights a week, 8 weeks", { teams: 12, times: 3, courts: 2, weeks: 8, days: [0, 2] }),
  season("8 teams, 1 court on some nights", {
    ...{ ...twoByTwo, weeks: 12 },
    night: (n, i) => (i % 3 === 2 ? { ...n, places: n.places.slice(0, 1) } : n),
  }),
  season("8 teams, 14 weeks, 3 played", {
    ...{ ...twoByTwo, weeks: 14 },
    locked: [
      ...firstWeek,
      ...[lock(1, 0, 0, 4, 6), lock(1, 0, 1, 5, 7), lock(1, 1, 0, 0, 2), lock(1, 1, 1, 1, 3)],
      ...[lock(2, 0, 0, 0, 3), lock(2, 0, 1, 4, 7), lock(2, 1, 0, 1, 2), lock(2, 1, 1, 5, 6)],
    ].map((g) => ({ ...g, played: "Final" })),
  }),
];
SEASONS.at(-1)!.setup.underway = { today: addDays(START, 14), ranked: SEASONS.at(-1)!.setup.teams.map((t) => t.id) };

/** What's wrong with a schedule, counted straight from the games. Smaller is better, except `closest`. */
export function quality({ setup, locked }: Season, games: Game[]) {
  const nights = new Map(setup.nights.map((n, i) => [n.dayId, { ...n, i }]));
  const spots = games.map((g) => `${g.night} ${g.slot} ${g.place}`);
  const off = (counts: number[]) => (counts.length ? Math.max(...counts) - Math.min(...counts) : 0);
  const has = (g: Game, t: string) => g.home === t || g.away === t;
  const at = (g: Game) => nights.get(g.night)?.i ?? -1;
  const out = {
    doubleBooked: spots.length - new Set(spots).size,
    nowhere: games.filter((g) => {
      const n = nights.get(g.night);
      return !n || !n.slots.some((s) => s.id === g.slot) || !n.places.some((p) => p.key === g.place);
    }).length,
    twiceANight: 0,
    acrossDivisions: 0,
    locksMoved: locked.filter(
      (l) => !games.some((g) => at(g) === at(l) && g.slot === l.slot && g.place === l.place && g.home === l.home && g.away === l.away),
    ).length,
    clashes: 0,
    openSpots: setup.nights.reduce((sum, n) => sum + n.slots.length * n.places.length, 0) - games.length,
    gamesOff: 0,
    pairsOff: 0,
    /** Nights between a pair's two closest games */
    closest: Infinity,
    timesOff: 0,
    courtsOff: 0,
    homeOff: 0,
    threeInARow: 0,
    backToBack: 0,
  };
  const division = new Map(setup.teams.map((t) => [t.id, t.division]));
  out.acrossDivisions = setup.hasDivisions ? games.filter((g) => division.get(g.home) !== division.get(g.away)).length : 0;
  for (const [a, b] of setup.apart)
    for (const g of games.filter((x) => has(x, a) && !has(x, b)))
      if (games.some((x) => x.night === g.night && x.slot === g.slot && has(x, b))) out.clashes++;
  const played: number[] = [];
  for (const { id } of setup.teams) {
    const mine = games.filter((g) => has(g, id)).sort((x, y) => at(x) - at(y));
    played.push(mine.length);
    out.twiceANight += mine.length - new Set(mine.map((g) => g.night)).size;
    const count = (of: (g: Game) => string, keys: string[]) => keys.map((k) => mine.filter((g) => of(g) === k).length);
    const slots = [...new Set(setup.nights.flatMap((n) => n.slots.map((s) => s.id)))];
    const places = [...new Set(setup.nights.flatMap((n) => n.places.map((p) => p.key)))];
    out.timesOff = Math.max(out.timesOff, off(count((g) => g.slot, slots)));
    out.courtsOff = Math.max(out.courtsOff, off(count((g) => g.place, places)));
    const home = mine.filter((g) => g.home === id).length;
    out.homeOff = Math.max(out.homeOff, Math.abs(2 * home - mine.length));
    for (const [of, keys] of [
      [(g: Game) => g.slot, slots],
      [(g: Game) => g.place, places],
    ] as const) {
      if (keys.length < 2) continue;
      mine.forEach((g, i) => {
        if (i < 1 || of(g) !== of(mine[i - 1])) return;
        out.backToBack++;
        if (i > 1 && of(g) === of(mine[i - 2])) out.threeInARow++;
      });
    }
    const rivals = setup.teams.filter((t) => t.id !== id && (!setup.hasDivisions || t.division === division.get(id)));
    const meetings = rivals.map((t) => mine.filter((g) => has(g, t.id)).map(at));
    out.pairsOff = Math.max(out.pairsOff, off(meetings.map((m) => m.length)));
    for (const m of meetings) m.forEach((n, i) => i && (out.closest = Math.min(out.closest, n - m[i - 1])));
  }
  out.gamesOff = off(played);
  return out;
}

/** The parts of quality() no schedule may ever get wrong. */
export const broken = (s: Season, games: Game[]) => {
  const { doubleBooked, nowhere, twiceANight, acrossDivisions, locksMoved } = quality(s, games);
  return { doubleBooked, nowhere, twiceANight, acrossDivisions, locksMoved };
};
export const SOUND = { doubleBooked: 0, nowhere: 0, twiceANight: 0, acrossDivisions: 0, locksMoved: 0 };

/** Seasons nobody thought of: a small seeded draw of teams, room, weeks, divisions, nights a week and locks. */
export function drawnSeason(seed: number): Season {
  let x = seed * 2654435761;
  const int = (n: number) => {
    x = Math.imul(x ^ (x >>> 15), 2246822519) ^ (seed + 1);
    return ((x ^ (x >>> 13)) >>> 0) % n;
  };
  for (let i = 0; i < 5; i++) int(2);
  const teams = 4 + int(15);
  const divisions = teams >= 12 && int(3) === 0 ? 2 : undefined;
  const shape: Shape = {
    ...{ teams, divisions },
    times: 1 + int(4),
    courts: 1 + int(3),
    weeks: 4 + int(11),
    days: int(5) === 0 ? [0, 3] : undefined,
    apart: int(2) ? [[0, divisions ?? 1]] : [],
    // A game in the first week, on the earliest court
    locked: int(2) ? [lock(0, 0, 0, 2, 2 + (divisions ?? 1))] : [],
  };
  if (int(6) === 0 && shape.courts > 1) shape.night = (n, i) => (i % 2 ? { ...n, places: n.places.slice(1) } : n);
  const { night, locked, ...rest } = shape;
  return season(`${seed}: ${JSON.stringify({ ...rest, ...(night && { uneven: true }), ...(locked!.length && { locked: true }) })}`, shape);
}

/** Generates (or improves `from`) by seed, with no clock, so a run always gives the same games. */
export function make(s: Season, from?: Game[]) {
  let games = from ?? [];
  const keep = (g: Game[] | null) => void (games = g ?? games);
  if (from) improve(s.setup, s.settings, from, "low", keep, 2);
  else generate(s.setup, s.settings, s.locked, "low", keep);
  return games;
}

/** Generate, then Improve: both follow every hard rule. */
export function checkSeason(s: Season) {
  const games = make(s);
  sound(s, games);
  const better = make(s, games);
  sound(s, better);
  expect(better).toHaveLength(games.length);
}

export function sound(s: Season, games: Game[]) {
  expect(broken(s, games)).toEqual(SOUND);
  expect(issuesOf(s.setup, games).filter((i) => i.level === "error")).toEqual([]);
}
