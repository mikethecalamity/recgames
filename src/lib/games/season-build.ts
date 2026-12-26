/**
 * The glue between a season (teams, nights, each night's times and places) and the schedule generator. Pure.
 *
 * Nights that share a shape go straight to solveSeason (a night's 1st time and court are the
 * solver's slot 0 and court 0, whatever the clock says that day). Nights too different to share a shape
 * take the simpler way: round-robin pairings, then games placed into each night's own times and places.
 */
import { groups, type Divisions } from "./divisions";
import { venueLabel } from "../venue-label";
import { lexLess } from "./anneal";
import { checkSchedule, describeIssue, type CheckMatch, type ScheduleIssue } from "./check-schedule";
import { mondayOf, weekday } from "./dates";
import { zonedInstant } from "./links";
import { matchupsLeft, type Meeting, type Pairing } from "./mid-season";
import type { Calendar } from "./multi-day";
import { roundRobin } from "./round-robin";
import {
  EFFORTS,
  RANKED,
  withSoft,
  rng,
  scheduleReport,
  solveSeason,
  type Effort,
  type RankedRule,
  type SolvedGame,
  type SolverInput,
  type SolverResult,
  type TeamReport,
} from "./season-solver";
import { pairKey } from "./slotting";

export interface Slot {
  id: string;
  /** "18:30" */
  time: string;
}
/** A court, or a venue without courts (a park) */
export interface Place {
  key: string;
  courtId: string | null;
  label: string;
  /** The venue's name and nickname, and the court's own name, for matching an imported file */
  venue?: string[];
  court?: string;
}
export interface Night {
  dayId: string;
  date: string;
  slots: Slot[];
  places: Place[];
}
export interface Team {
  id: string;
  name: string;
}
export interface Setup {
  /** The season's divisions, when it has them on */
  divisions?: Divisions | null;
  teams: Team[];
  nights: Night[];
  apart: [string, string][];
  requests: { team: string; kind: "bye" | "early" | "late"; date: string | null; priority: number }[];
  /** Set once any game has a result: nights up to today take no new games. `ranked`: team ids, best first */
  underway?: {
    today: string;
    ranked: string[];
    /** With divisions: each one's own standings, best first */
    tables?: string[][];
  };
}
export interface Settings {
  /** Times each pair plays; null = fill every night */
  meetings: number | null;
  rules: RankedRule[];
  /** Games a week for each team, with more than one game night a week; null = whatever the room gives */
  perWeek: number | null;
  /** Once the season is under way: match teams by the standings for this many nights (0 = all left); null = everyone plays everyone */
  swiss: number | null;
  /**
   * With divisions on, games between them: none, once each division has played itself ("first"), or whenever ("mixed": the
   * season is scheduled as if there were no divisions)
   */
  cross?: "first" | "mixed";
  /** Who Swiss matches a team with, with divisions on: its own division unless this says otherwise */
  swissVs?: "other" | "anyone";
}
/** A game by id: night = event_days, slot = event_slots, place = Place.key ("" = not set) */
export interface Game {
  /** The saved match this is; none for a new game */
  id?: string;
  night: string;
  slot: string;
  place: string;
  home: string;
  away: string;
  locked?: boolean;
  /** Doesn't count in the standings. Always locked: the generator would drop it or lose the mark. */
  exhibition?: boolean;
  /** Has a result, or was postponed or cancelled: never moved, whatever the reason given here ("Final") */
  played?: string;
}

export const DEFAULT_SETTINGS: Settings = { meetings: null, rules: [...RANKED], perWeek: null, swiss: null };
export const PER_WEEK = [1, 2, 3];

/** events.schedule_rules → settings; anything odd falls back to the default. */
export function readSettings(json: unknown): Settings {
  const o = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const m = o.meetings;
  const saved = Array.isArray(o.rules) ? (o.rules as RankedRule[]) : [];
  const listed = saved.filter((r, i) => RANKED.includes(r) && saved.indexOf(r) === i);
  // Saved when repeats were on the list ("time_streaks"): that version's default order is today's
  const was = RANKED.filter((r) => r !== "bye_requests" && listed.includes(r));
  was.splice(was.indexOf("bye_b2b") + 1, 0, "bye_requests");
  const order = saved.includes("time_streaks" as RankedRule) && listed.join() === was.join() ? [] : listed;
  const rules = [...order, ...RANKED.filter((r) => !order.includes(r))];
  // An order saved before days were split: the new rule takes its usual place, ahead of times
  if (order.length && !order.includes("day_split")) {
    rules.splice(rules.indexOf("day_split"), 1);
    rules.splice(rules.indexOf("time_split"), 0, "day_split");
  }
  return {
    meetings: Number.isInteger(m) && (m as number) >= 1 && (m as number) <= 10 ? (m as number) : null,
    rules,
    perWeek: PER_WEEK.includes(o.perWeek as number) ? (o.perWeek as number) : null,
    swiss: Number.isInteger(o.swiss) && (o.swiss as number) >= 0 && (o.swiss as number) <= 100 ? (o.swiss as number) : null,
    ...((o.cross === "first" || o.cross === "mixed") && { cross: o.cross }),
    ...((o.swissVs === "other" || o.swissVs === "anyone") && { swissVs: o.swissVs }),
  };
}

/** A night that takes no new games: today's or earlier, once the season is under way. */
export const nightOver = (setup: Setup, night: Night | undefined) => !!setup.underway && !!night && night.date <= setup.underway.today;

export const gameKey = (g: Game) => `${g.night}|${g.home}|${g.away}`;

/**
 * Gives reworked games the ids of the saved games they came from: the same two teams either way round, on the same night
 * first, then the nearest night.
 */
export function keepIds(setup: Setup, before: Game[], after: Game[]): Game[] {
  const at = new Map(setup.nights.map((n, i) => [n.dayId, i]));
  const free = before.filter((g) => g.id);
  const out: Game[] = after.map((g) => ({ ...g, id: undefined }));
  const claim = (g: Game, sameNight: boolean) => {
    const found = free
      .filter((b) => pairKey(b.home, b.away) === pairKey(g.home, g.away) && (!sameNight || b.night === g.night))
      .sort((a, b) => Math.abs((at.get(a.night) ?? 0) - at.get(g.night)!) - Math.abs((at.get(b.night) ?? 0) - at.get(g.night)!))[0];
    if (!found) return;
    g.id = found.id;
    if (found.exhibition) Object.assign(g, { exhibition: true, locked: true });
    free.splice(free.indexOf(found), 1);
  };
  for (const g of out) claim(g, true);
  for (const g of out) if (!g.id) claim(g, false);
  return out;
}

/** A game edited to be between two other teams is a new game, not the saved one. */
export function dropChangedIds(saved: Game[], games: Game[]): Game[] {
  const pairs = new Map(saved.map((g) => [g.id, pairKey(g.home, g.away)]));
  return games.map((g) => (g.id && pairs.has(g.id) && pairs.get(g.id) !== pairKey(g.home, g.away) ? { ...g, id: undefined } : g));
}

// ---------------------------------------------------------------------------
// The nights
// ---------------------------------------------------------------------------
type Weekday = number | null | undefined;
export interface NightRows {
  days: { id: string; plays_on: string }[];
  slots: { id: string; starts_at: string; weekday?: Weekday }[];
  eventVenues: { venue_id: string; weekday?: Weekday; sort_order: number }[];
  eventCourts: { court_id: string; weekday?: Weekday; sort_order: number }[];
  venues: { id: string; name: string; nickname?: string | null; courts: { id: string; name: string }[] }[];
}

/** Each night with its own times and places: a weekday with rows of its own uses those instead of the season's. */
export function buildNights(rows: NightRows): Night[] {
  const on = <T extends { weekday?: Weekday }>(list: T[], d: number) => {
    const own = list.filter((r) => r.weekday === d);
    return own.length ? own : list.filter((r) => r.weekday == null);
  };
  const venueById = new Map(rows.venues.map((v) => [v.id, v]));
  return [...rows.days]
    .sort((a, b) => a.plays_on.localeCompare(b.plays_on))
    .map((day) => {
      const d = weekday(day.plays_on);
      const slots = on(rows.slots, d)
        .map((s) => ({ id: s.id, time: s.starts_at.slice(0, 5) }))
        .sort((a, b) => a.time.localeCompare(b.time));
      // Venues and courts are saved together: a day with its own venues uses its own courts too
      const ownPlaces = rows.eventVenues.some((v) => v.weekday === d) || rows.eventCourts.some((c) => c.weekday === d);
      const mine = (w: Weekday) => (ownPlaces ? w === d : w == null);
      const venues = rows.eventVenues.filter((v) => mine(v.weekday)).sort((a, b) => a.sort_order - b.sort_order);
      const courts = rows.eventCourts.filter((c) => mine(c.weekday)).sort((a, b) => a.sort_order - b.sort_order);
      const places = venues.flatMap(({ venue_id }): Place[] => {
        const v = venueById.get(venue_id);
        if (!v) return [];
        const names = [v.name, ...(v.nickname ? [v.nickname] : [])];
        if (!v.courts.length) return [{ key: `park:${v.id}`, courtId: null, label: venueLabel(v), venue: names }];
        return courts.flatMap(({ court_id }) => {
          const c = v.courts.find((x) => x.id === court_id);
          return c ? [{ key: c.id, courtId: c.id, label: venueLabel(v, c.name), venue: names, court: c.name }] : [];
        });
      });
      return { dayId: day.id, date: day.plays_on, slots, places };
    });
}

/** Saved matches → games. A park game has no court: it takes the night's next free park at that time. */
export function savedGames(
  setup: Setup,
  rows: {
    id?: string;
    day_id: string | null;
    slot_id: string | null;
    court_id: string | null;
    venue_id?: string | null;
    home_team_id: string | null;
    away_team_id: string | null;
    exhibition?: boolean;
  }[],
): Game[] {
  const nights = new Map(setup.nights.map((n) => [n.dayId, n]));
  const taken = new Set<string>();
  const order = new Map(setup.nights.map((n, i) => [n.dayId, i]));
  const games = rows.map((r): Game => {
    const night = nights.get(r.day_id ?? "");
    const slot = night?.slots.find((s) => s.id === r.slot_id)?.id ?? "";
    // A court, the park the game names, or (a game with neither) the next free park
    const place = night?.places.find((p) =>
      r.court_id
        ? p.courtId === r.court_id
        : r.venue_id
          ? p.key === `park:${r.venue_id}`
          : !p.courtId && !taken.has(`${night.dayId}|${slot}|${p.key}`),
    );
    if (place) taken.add(`${night!.dayId}|${slot}|${place.key}`);
    return {
      id: r.id,
      night: r.day_id ?? "",
      slot,
      place: place?.key ?? "",
      home: r.home_team_id ?? "",
      away: r.away_team_id ?? "",
      ...(r.exhibition && { exhibition: true, locked: true }),
    };
  });
  return sortGames(setup, games, order);
}

export function sortGames(setup: Setup, games: Game[], order = new Map(setup.nights.map((n, i) => [n.dayId, i]))): Game[] {
  const at = (g: Game) => {
    const n = setup.nights[order.get(g.night) ?? -1];
    const s = n?.slots.findIndex((x) => x.id === g.slot) ?? -1;
    const p = n?.places.findIndex((x) => x.key === g.place) ?? -1;
    return (order.get(g.night) ?? 9999) * 1e6 + (s + 1) * 1e3 + p;
  };
  return [...games].sort((a, b) => at(a) - at(b));
}

// ---------------------------------------------------------------------------
// What's needed, and whether it fits
// ---------------------------------------------------------------------------
export interface Problem {
  text: string;
  page?: "teams" | "venues" | "settings";
}
export interface Plan {
  problems: Problem[];
  teams: string[];
  /** Games a night */
  perNight: number;
  /** Nights used */
  weeks: number;
  needed: number;
  room: number;
  /** The common times and courts the solver can be given; null = place night by night */
  shape: { slots: number; courts: number } | null;
  /** The matchups already chosen night by night, when nights hold different numbers of games */
  games: Loose[] | null;
  /** More than one game night in a week: the nights and each week's games, for multi-day.ts */
  calendar: Calendar | null;
  /** Set when divisions keep some teams from meeting: the teams of each, and the nights each takes to play itself once */
  divided?: { teams: string[][]; first: boolean; nights: number; meetings: number | null };
}

/** The divisions as groups of teams, when the settings keep them from meeting (at first, or at all). */
const divided = (setup: Setup, settings: Settings) =>
  setup.divisions && settings.cross !== "mixed"
    ? groups(setup.divisions, setup.teams)
        .map((g) => g.teams.map((t) => t.id))
        .filter((g) => g.length)
    : null;

/** More than one game night in some calendar week. */
export const multiDay = (nights: Night[]) => new Set(nights.map((n) => mondayOf(n.date))).size < nights.length;

const roundsOf = (n: number) => (n % 2 ? n : n - 1);

/**
 * A night at a time, when nights can't all hold the same number of games: takes pairs from a round robin (all of one
 * cycle before the next), teams with the fewest games first, so byes even out. `cycles` null = fill every night;
 * otherwise `left` counts the games that didn't fit.
 */
function spread(teams: string[], room: number[], cycles: number | null, locked: Loose[] = []): { games: Loose[]; left: number } {
  const circle = roundRobin(teams, { cycles: 2 });
  const rounds = circle.length / 2;
  const cycle = (c: number) => circle.slice((c % 2) * rounds, ((c % 2) + 1) * rounds).flatMap((r) => r.games);
  const pool: { home: string; away: string; cycle: number }[] = [];
  const played = new Map(teams.map((t) => [t, 0]));
  const games: Loose[] = [...locked];
  // A locked game is one of its pair's meetings
  const owed = new Map<string, number>();
  for (const g of locked) {
    owed.set(pairKey(g.home, g.away), (owed.get(pairKey(g.home, g.away)) ?? 0) + 1);
    for (const t of [g.home, g.away]) played.set(t, played.get(t)! + 1);
  }
  let loaded = 0;
  const load = () => {
    if (cycles !== null && loaded >= cycles) return false;
    for (const g of cycle(loaded)) {
      const k = pairKey(g.home, g.away);
      if (owed.get(k)) owed.set(k, owed.get(k)! - 1);
      else pool.push({ ...g, cycle: loaded });
    }
    loaded++;
    return true;
  };
  room.forEach((cap, night) => {
    const here = locked.filter((g) => g.night === night);
    const busy = new Set(here.flatMap((g) => [g.home, g.away]));
    for (let k = here.length; k < cap && teams.length - busy.size >= 2; k++) {
      const free = () => pool.filter((g) => !busy.has(g.home) && !busy.has(g.away));
      while (!free().length && load());
      const count = (g: { home: string; away: string }) => played.get(g.home)! + played.get(g.away)!;
      const next = free().sort((a, b) => a.cycle - b.cycle || count(a) - count(b))[0];
      if (!next) break;
      pool.splice(pool.indexOf(next), 1);
      for (const t of [next.home, next.away]) {
        busy.add(t);
        played.set(t, played.get(t)! + 1);
      }
      games.push({ night, home: next.home, away: next.away, cell: -1, locked: false });
    }
  });
  if (cycles !== null) while (load());
  return { games, left: cycles === null ? 0 : pool.length };
}

/** A season where the divisions don't meet, or not until each has played itself. */
function planDivided(setup: Setup, settings: Settings, divisions: string[][]): Plan {
  const { nights } = setup;
  const first = settings.cross === "first";
  const teams = setup.teams.map((t) => t.id);
  const cap = (n: Night) => n.slots.length * n.places.length;
  const pairs = (n: number) => (n * (n - 1)) / 2;
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const own = sum(divisions.map((d) => Math.floor(d.length / 2)));
  const all = Math.floor(teams.length / 2);
  const problems: Problem[] = [];
  if (!first && divisions.some((d) => d.length < 2))
    problems.push({ text: "A division with one team has nobody to play. Move the team, or turn on Cross-division games.", page: "teams" });
  const perDay = nights.map((n) => Math.min(cap(n), first ? all : own));
  const weekOf = [...new Set(nights.map((n) => mondayOf(n.date)))];
  const days = weekOf.map((w) => nights.flatMap((n, i) => (mondayOf(n.date) === w ? [i] : [])));
  const most = settings.perWeek ?? undefined;
  /** Nights until every pair of a division has met `times` times: by the room there is, and at least its own rounds */
  const until = (times: number) => {
    const games = times * sum(divisions.map((d) => pairs(d.length)));
    let have = 0;
    const byRoom = nights.findIndex((n) => (have += Math.min(own, cap(n))) >= games) + 1;
    const rounds = times * Math.max(...divisions.map((d) => (d.length > 1 ? roundsOf(d.length) : 0)));
    // Past the season's end, as if every night were its fullest
    const beyond = nights.length + Math.ceil((games - have) / Math.max(1, Math.min(own, Math.max(...nights.map(cap)))));
    // A team plays at most `most` rounds in a week
    let had = 0;
    let byRounds = 0;
    for (const d of days) {
      const here = Math.min(d.length, most ?? d.length, rounds - had);
      had += here;
      byRounds += here && had === rounds ? here : here && d.length;
    }
    if (had < rounds) byRounds = nights.length + rounds - had;
    return Math.max(byRounds, byRoom || beyond);
  };
  const games = days.map((d) => Math.min(sum(d.map((i) => perDay[i])), most ? Math.floor((teams.length * most) / 2) : Infinity));
  const room = sum(games);
  const needed =
    settings.meetings === null ? room : settings.meetings * (first ? pairs(teams.length) : sum(divisions.map((d) => pairs(d.length))));
  if (settings.meetings !== null && (needed > room || (!first && until(settings.meetings) > nights.length)))
    problems.push({
      text: `That takes more nights than the season's ${nights.length} have room for. Add nights, times or venues, or have pairs play fewer times.`,
      page: "settings",
    });
  return {
    problems,
    teams,
    perNight: Math.max(0, ...perDay),
    weeks: nights.length,
    needed,
    room,
    shape: { slots: Math.max(...nights.map((n) => n.slots.length)), courts: Math.max(...nights.map((n) => n.places.length)) },
    games: null,
    calendar: {
      nights: nights.map((x) => ({
        week: weekOf.indexOf(mondayOf(x.date)),
        day: weekday(x.date),
        times: x.slots.map((s) => s.time),
        courts: x.places.map((p) => p.key),
      })),
      games,
      most,
    },
    divided: { teams: divisions, first, nights: until(1), meetings: settings.meetings },
  };
}

export function planSeason(setup: Setup, settings: Settings): Plan {
  const problems: Problem[] = [];
  const teams = setup.teams.map((t) => t.id);
  if (teams.length < 2) problems.push({ text: "Add at least 2 teams.", page: "teams" });

  const { nights } = setup;
  if (!nights.length) problems.push({ text: "No game nights yet: set the season's dates.", page: "settings" });
  if (nights.some((n) => !n.slots.length)) problems.push({ text: "Add time slots.", page: "venues" });
  if (nights.some((n) => !n.places.length)) problems.push({ text: "Pick a venue and its places to play.", page: "venues" });
  if (setup.divisions && setup.teams.some((t) => !setup.divisions!.of.get(t.id)))
    problems.push({ text: "Put every team in a division first.", page: "teams" });
  const ready = !problems.length;

  const split = divided(setup, settings);
  if (ready && split) return planDivided(setup, settings, split);

  const cap = (n: Night) => n.slots.length * n.places.length;
  const full = Math.floor(teams.length / 2);
  const pairs = (teams.length * (teams.length - 1)) / 2;
  const room = nights.reduce((sum, n) => sum + Math.min(cap(n), full), 0);
  let needed = settings.meetings === null ? room : settings.meetings * pairs;
  let shape: Plan["shape"] = null;
  let games: Loose[] | null = null;
  let weeks = 0;
  let sitOuts = false;
  let perNight = full;
  const short = (w: number) =>
    problems.push({
      text: `That takes ${w > nights.length ? "more" : w} nights than the season's ${nights.length} have room for. Add nights, times or venues, or have pairs play fewer times.`,
      page: "settings",
    });

  let calendar: Calendar | null = null;
  if (ready && multiDay(nights)) {
    const n = teams.length;
    const weekList = [...Map.groupBy(nights, (x) => mondayOf(x.date)).values()];
    const holds = weekList.map((list) => list.reduce((sum, x) => sum + Math.min(cap(x), Math.floor(n / 2)), 0));
    const k = settings.perWeek;
    const perWeek = weekList.map((list, w) => Math.min(holds[w], Math.floor((n * Math.min(k ?? list.length, list.length)) / 2)));
    const most = Math.max(...weekList.map((list) => list.length));
    const room1 = Math.max(...holds);
    if (k !== null && k > most) {
      problems.push({ text: `Teams can't play ${k} games a week: there are only ${most} game nights a week.` });
    } else if (k !== null && Math.floor((n * k) / 2) > room1) {
      problems.push({
        text: `${n} teams playing ${k} game${k === 1 ? "" : "s"} a week needs ${Math.floor((n * k) / 2)} games, and a week has room for ${room1}. Add times or venues, or lower games per week.`,
        page: "venues",
      });
    }
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    needed = settings.meetings === null ? sum(perWeek) : settings.meetings * pairs;
    if (needed > sum(perWeek)) short(nights.length + 1);
    let left = needed;
    const games = perWeek.map((g) => {
      const here = Math.min(g, left);
      left -= here;
      return here;
    });
    while (games.length && !games.at(-1)) games.pop();
    const used = weekList.slice(0, games.length);
    weeks = used.flat().length;
    calendar = {
      nights: used.flatMap((list, week) =>
        list.map((x) => ({ week, day: weekday(x.date), times: x.slots.map((s) => s.time), courts: x.places.map((p) => p.key) })),
      ),
      games,
    };
    const all = used.flat();
    shape = { slots: Math.max(0, ...all.map((x) => x.slots.length)), courts: Math.max(0, ...all.map((x) => x.places.length)) };
  } else if (ready) {
    const fits = nights.map((n) => Math.min(full, cap(n)));
    const total = settings.meetings === null ? null : needed;
    weeks = nights.length;
    if (total !== null) {
      let sum = 0;
      weeks = 1 + fits.findIndex((k) => (sum += k) >= total);
      if (!weeks) weeks = nights.length + 1;
    }
    const used = nights.slice(0, weeks);
    const k = fits[0];
    const slots = Math.min(...used.map((n) => n.slots.length));
    const courts = Math.min(...used.map((n) => n.places.length));
    const even = fits.slice(0, weeks).every((x) => x === k);
    sitOuts = fits.slice(0, weeks).some((x) => x < full);
    const exact = total === null || total % k === 0;
    if (weeks > nights.length) short(weeks);
    else if (even && exact && slots * courts >= k) shape = { slots, courts };
    else if (sitOuts) {
      // Nights that can't all take the same games: fill each with what it holds
      const made = spread(teams, fits.slice(0, weeks), settings.meetings);
      if (made.left) short(nights.length + 1);
      games = made.games;
      weeks = 1 + Math.max(-1, ...games.map((g) => g.night));
      if (settings.meetings === null) needed = games.length;
    }
    perNight = k;
  }

  return { problems, teams, perNight, weeks, needed, room, shape, games, calendar };
}

/**
 * The rules that can matter in this season, in the admin's order: nothing to even out with one time or one venue, no byes
 * when every team plays every week, and so on. The page lists only these and the solver works on only these.
 */
export function rulesInUse(setup: Setup, settings: Settings, plan: Plan): RankedRule[] {
  const { nights, requests } = setup;
  const days = multiDay(nights);
  // Not set up yet: anything could still matter
  if (plan.teams.length < 2 || !nights.length || nights.some((n) => !n.slots.length || !n.places.length))
    return settings.rules.filter((r) => days || r !== "day_split");
  const n = plan.teams.length;
  const times = new Set(nights.flatMap((x) => x.slots.map((s) => s.time))).size > 1;
  const byes = plan.calendar
    ? plan.calendar.games.some((g) => 2 * g < n)
    : n % 2 === 1 || nights.slice(0, plan.weeks).some((x) => 2 * x.slots.length * x.places.length < n);
  const asked = (kinds: string[], dated: boolean) => requests.some((r) => kinds.includes(r.kind) && !!r.date === dated);
  const matters: Record<RankedRule, boolean> = {
    no_rematch_b2b: settings.swiss !== null || !!plan.divided || plan.needed > (n * (n - 1)) / 2,
    bye_balance: byes,
    bye_requests: byes && asked(["bye"], true),
    bye_b2b: byes,
    bye_halves: byes,
    bye_spacing: byes,
    day_split: days,
    time_split: times,
    court_split: new Set(nights.flatMap((x) => x.places.map((p) => p.key))).size > 1,
    keep_apart: setup.apart.length > 0,
    // Sitting out that night misses the request too
    dated_requests: (times || byes) && asked(["early", "late"], true),
    season_requests: times && asked(["early", "late"], false),
  };
  return settings.rules.filter((r) => matters[r]);
}

/** One line when teams don't all play the same number of games, or null. */
export function unevenLine(setup: Setup, games: Game[]): string | null {
  if (!games.length) return null;
  const counts = setup.teams.map((t) => ({ name: t.name, n: games.filter((g) => g.home === t.id || g.away === t.id).length }));
  const tally = Map.groupBy(counts, (c) => c.n);
  if (tally.size < 2) return null;
  const [usual, most] = [...tally].sort((a, b) => b[1].length - a[1].length)[0];
  const odd = counts.filter((c) => c.n !== usual);
  if (odd.length > 3 || most.length < 2) {
    return `Teams play between ${Math.min(...counts.map((c) => c.n))} and ${Math.max(...counts.map((c) => c.n))} games.`;
  }
  return `${odd.map((c) => `${c.name} plays ${c.n}`).join(", ")}, everyone else ${usual}.`;
}

// ---------------------------------------------------------------------------
// To and from the solver
// ---------------------------------------------------------------------------
/** Null when a game sits outside the common shape or the nights used. */
function toSolved(setup: Setup, plan: Plan, g: Game): SolvedGame | null {
  const week = setup.nights.findIndex((n) => n.dayId === g.night);
  const night = setup.nights[week];
  const slot = night?.slots.findIndex((s) => s.id === g.slot) ?? -1;
  const court = night?.places.findIndex((p) => p.key === g.place) ?? -1;
  if (!plan.shape || week < 0 || week >= plan.weeks || slot < 0 || court < 0) return null;
  if (slot >= plan.shape.slots || court >= plan.shape.courts) return null;
  return { week, slot, court, home: g.home, away: g.away };
}

function fromSolved(setup: Setup, games: SolvedGame[], locked: Game[]): Game[] {
  const keys = new Set(locked.map(gameKey));
  return games.map((s) => {
    const n = setup.nights[s.week];
    const g: Game = { night: n.dayId, slot: n.slots[s.slot].id, place: n.places[s.court].key, home: s.home, away: s.away };
    return keys.has(gameKey(g)) ? { ...g, locked: true } : g;
  });
}

function solverInput(setup: Setup, settings: Settings, plan: Plan): SolverInput {
  const { teams } = plan;
  const sitting = teams.length % 2 === 1 || plan.perNight < Math.floor(teams.length / 2);
  return {
    teams,
    weeks: plan.weeks,
    slots: plan.shape!.slots,
    courts: plan.shape!.courts,
    ...(plan.calendar && { calendar: plan.calendar }),
    ...(plan.divided && {
      divisions: {
        of: teams.map((t) => plan.divided!.teams.findIndex((d) => d.includes(t))),
        first: plan.divided.first,
        meetings: plan.divided.meetings,
      },
    }),
    keepApart: setup.apart.filter(([a, b]) => a !== b && teams.includes(a) && teams.includes(b)),
    rules: withSoft(rulesInUse(setup, settings, plan)),
    requests: setup.requests.flatMap((r) => {
      const week = r.date ? setup.nights.findIndex((n) => n.date === r.date) : undefined;
      if (!teams.includes(r.team) || (week !== undefined && (week < 0 || week >= plan.weeks))) return [];
      if (r.kind === "bye" && (week === undefined || !(sitting || plan.calendar))) return [];
      return [{ team: r.team, kind: r.kind, priority: r.priority, ...(week !== undefined && { week }) }];
    }),
  };
}

// ---------------------------------------------------------------------------
// The simpler way: pairings, then places
// ---------------------------------------------------------------------------
interface Loose {
  night: number;
  home: string;
  away: string;
  /** slot * places + place; -1 = not placed yet */
  cell: number;
  locked: boolean;
}

function pairings({ teams, weeks }: Plan): Loose[] {
  const rounds = roundRobin(teams, { cycles: Math.ceil(weeks / roundsOf(teams.length)) }).map((r) => r.games);
  return rounds.slice(0, weeks).flatMap((games, night) => games.map((g) => ({ night, ...g, cell: -1, locked: false })));
}

/**
 * Puts each game at a time and place of its night, evening out every team's times and courts (and back-to-back
 * repeats), with kept-apart teams at different times. Locked games stay. Starts from the cells given and only keeps
 * changes that are no worse, so it never makes a schedule worse.
 */
function place(nights: Night[], games: Loose[], apart: Set<string>, moves: number): Loose[] {
  const out = games.map((g) => ({ ...g }));
  const cells = nights.map((n) => n.slots.length * n.places.length);
  const byNight = nights.map((_, i) => out.filter((g) => g.night === i));
  byNight.forEach((list, i) => {
    const used = new Set<number>();
    // Locked games first; a game on a spot already taken gets another
    for (const g of [...list].sort((a, b) => Number(b.locked) - Number(a.locked))) {
      if (used.has(g.cell) && !g.locked) g.cell = -1;
      used.add(g.cell);
    }
    let next = 0;
    for (const g of list) {
      if (g.cell >= 0) continue;
      while (used.has(next)) next++;
      if (next >= cells[i]) throw new Error(`There isn't room for ${list.length} games on ${nights[i].date}.`);
      g.cell = next;
      used.add(next);
    }
  });
  const cost = () => {
    const count = new Map<string, number>();
    const last = new Map<string, [number, number]>();
    let c = 0;
    byNight.forEach((list, i) => {
      const places = nights[i].places.length;
      for (const g of list) {
        const slot = Math.floor(g.cell / places);
        const court = g.cell % places;
        for (const t of [g.home, g.away]) {
          for (const k of [`${t}s${slot}`, `${t}c${court}`]) {
            const n = count.get(k) ?? 0;
            c += 4 * (2 * n + 1);
            count.set(k, n + 1);
          }
          const prev = last.get(t);
          if (prev) c += Number(prev[0] === slot) + Number(prev[1] === court);
          last.set(t, [slot, court]);
        }
      }
      for (const a of list) {
        for (const b of list) {
          if (a === b || Math.floor(a.cell / places) !== Math.floor(b.cell / places)) continue;
          for (const x of [a.home, a.away]) {
            for (const y of [b.home, b.away]) {
              if (x === y) c += 100_000;
              else if (apart.has(pairKey(x, y))) c += 1000;
            }
          }
        }
      }
    });
    return c;
  };
  let seed = 1;
  const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let cur = cost();
  for (let i = 0; i < moves && out.length; i++) {
    const g = out[rand(out.length)];
    const to = rand(cells[g.night]);
    const other = byNight[g.night].find((x) => x.cell === to);
    if (g.locked || other === g || other?.locked) continue;
    const from = g.cell;
    g.cell = to;
    if (other) other.cell = from;
    const c = cost();
    if (c <= cur) cur = c;
    else {
      g.cell = from;
      if (other) other.cell = to;
    }
  }
  return out;
}

function fromLoose(setup: Setup, games: Loose[]): Game[] {
  return sortGames(
    setup,
    games.map((g) => {
      const n = setup.nights[g.night];
      const game: Game = {
        night: n.dayId,
        slot: n.slots[Math.floor(g.cell / n.places.length)].id,
        place: n.places[g.cell % n.places.length].key,
        home: g.home,
        away: g.away,
      };
      return g.locked ? { ...game, locked: true } : game;
    }),
  );
}

const apartSet = (setup: Setup) => new Set(setup.apart.map(([a, b]) => pairKey(a, b)));
const MOVES = 4000;
const QUICK_MOVES = 300;

// ---------------------------------------------------------------------------
// Generate and improve
// ---------------------------------------------------------------------------
/** A better (complete, valid) schedule, and how far along the run is. */
export type OnBest = (games: Game[] | null, step: number, steps: number) => void;

const values = (r: SolverResult) => [...(r.first ?? []), ...r.scores.map((s) => s.value)];

/** The locked games as they were (ids and all) in place of the solver's copies; throws if one went missing. */
function withLocked(locked: Game[], games: Game[]): Game[] {
  const key = (g: Game) => `${g.night}|${g.slot}|${g.place}|${g.home}|${g.away}`;
  const mine = new Map(locked.map((g) => [key(g), g]));
  const out = games.map((g) => {
    const own = mine.get(key(g));
    mine.delete(key(g));
    return own ?? g;
  });
  if (mine.size) throw new Error("Couldn't keep every locked game. Unlock some and try again.");
  return out;
}

/** Why the locked games can't all stand, in words; null if nothing obvious. */
function lockProblem(setup: Setup, plan: Plan, locked: Game[]): string | null {
  const clash = issuesOf(setup, locked).find((i) => i.level === "error");
  if (clash) return `Locked games: ${clash.text}`;
  const names = new Map(setup.teams.map((t) => [t.id, t.name]));
  // Each pair meets once in every full round of weeks before any rematch
  const seen = new Set<string>();
  for (const g of locked) {
    // With several nights a week, multi-day.ts weighs rematches itself
    if (!plan.teams.includes(g.home) || plan.calendar) continue;
    const per = roundsOf(plan.teams.length);
    const from = Math.floor(setup.nights.findIndex((n) => n.dayId === g.night) / per) * per;
    const key = `${from}|${pairKey(g.home, g.away)}`;
    if (seen.has(key)) {
      return `${names.get(g.home)} and ${names.get(g.away)} are locked twice in weeks ${from + 1}–${from + per}, but they play each other once before any rematch. Unlock or remove one.`;
    }
    seen.add(key);
  }
  return null;
}

/**
 * How long a run gets: about 2 seconds for each game that isn't locked. Measured on seasons of 4 to 24 teams (Dec 23):
 * the last real gain came at about a quarter of that, which leaves room for a slower computer or phone (Mike, Dec 23).
 */
export function runSeconds(plan: Plan, locked: number): number {
  const open = Math.max(0, gamesIn(plan) - locked);
  return Math.min(360, Math.max(20, 5 * Math.round((2 * open) / 5)));
}

/** The part of the time that may pass with nothing better before a run stops. */
export const PATIENCE = 1 / 3;

/** A time budget and the clock it's measured on. Without one the search stops after its usual runs. */
export interface Time {
  ms: number;
  now: () => number;
  /** Stop after this long with nothing better; none = use all the time */
  patience?: number;
}

/** Why a run ended: no better schedule exists, nothing better turned up for a while, its time was up, or it could only move times and courts. */
export type Ended = "best" | "quiet" | "time" | "timesOnly";

interface Best {
  values: number[];
  games: SolvedGame[];
  /** No schedule does better */
  proven: boolean;
}
const bestOf = (r: SolverResult): Best => ({ values: values(r), games: r.games, proven: r.proven || values(r).every((v) => v === 0) });

/**
 * The rest of the budget: fresh seeds, taking turns with improving the best so far. No round starts that would, going by
 * the last of its kind, run more than a tenth past the end. Stops sooner when no schedule can be better, or after
 * `patience` with nothing better.
 */
function keepGoing(
  time: Time,
  end: number,
  input: SolverInput,
  effort: Effort,
  best: Best,
  roundMs: number,
  found: (games: SolvedGame[]) => void,
): Ended {
  const took = [roundMs, roundMs];
  let better = time.now();
  for (let k = 0; !best.proven; k++) {
    const t = time.now();
    if (t + took[k % 2] > end + time.ms / 10) return "time";
    if (t - better > (time.patience ?? Infinity)) return "quiet";
    try {
      const r = solveSeason({ ...input, effort, seed: 100 + k, ...(k % 2 && { current: best.games }) });
      if (lexLess(values(r), best.values)) {
        best = bestOf(r);
        better = time.now();
        found(r.games);
      } else if (r.proven) return "best";
    } catch {
      // This seed found no way; the next may
    }
    took[k % 2] = time.now() - t;
  }
  return "best";
}

/**
 * A new schedule. Calls onBest with a quick first one, then each better result: from each effort level up to the one
 * picked, then from more seeds until the time is up, so the caller can stop at any time and keep the last. Locked games
 * stay as they are and the rest is filled in around them.
 */
export function generate(setup: Setup, settings: Settings, locked: Game[], effort: Effort, onBest: OnBest, time?: Time): Ended {
  const end = time && time.now() + time.ms;
  const plan = planSeason(setup, settings);
  if (plan.problems.length) throw new Error(plan.problems[0].text);
  if (setup.underway && settings.swiss !== null) return fillRest(setup, settings, locked, effort, onBest);
  if (plan.divided) return divide(setup, settings, plan, locked, effort, onBest, time);
  if (setup.underway && !solverTakes(setup, plan, locked)) return fillRest(setup, settings, locked, effort, onBest);
  const stuck = lockProblem(setup, plan, locked);
  if (stuck) throw new Error(stuck);
  const apart = apartSet(setup);
  const top = EFFORTS.indexOf(effort);
  const full = !!plan.calendar || plan.perNight === Math.floor(plan.teams.length / 2);
  const locks = locked.map((g) => toSolved(setup, plan, g));
  // The solver can't hold locks when teams sit out for lack of room, or at times and courts only some nights have
  // shortcut: this path (very different nights) is one pass and doesn't use the whole time budget
  if (!plan.shape || (locked.length && (!full || locks.some((g) => !g)))) {
    const loose = locked.length ? fill(setup, settings, plan, locked) : (plan.games ?? pairings(plan));
    onBest(withLocked(locked, fromLoose(setup, place(setup.nights, loose, apart, MOVES * 2 ** top))), 1, 1);
    return "time";
  }
  const steps = top + 1;
  const need = Math.floor(plan.teams.length / 2);
  const drafted = !plan.calendar && !locked.length && plan.shape.slots * plan.shape.courts >= need;
  if (drafted) onBest(fromLoose(setup, place(setup.nights, pairings(plan), apart, MOVES)), 0, steps);
  const input = { ...solverInput(setup, settings, plan), locked: locks as SolvedGame[] };
  let best: Best | null = null;
  let failed = "";
  let took = 0;
  const runs: Partial<SolverInput>[] = EFFORTS.slice(0, steps).map((e) => ({ effort: e }));
  // With no draft to show (locks), a very short run goes first
  if (!drafted && time) runs.unshift({ movesPerRule: QUICK_MOVES });
  const show = (games: SolvedGame[], step: number) => onBest(withLocked(locked, fromSolved(setup, games, locked)), step, steps);
  runs.forEach((run, i) => {
    if (best?.proven) return;
    // A harder level takes about twice the one before: skip it rather than run far past the time
    if (best && time && time.now() + 2 * took > end! + time.ms / 10) return;
    const step = Math.max(0, i + steps - runs.length) + 1;
    const t = time?.now() ?? 0;
    let r: SolverResult;
    try {
      r = solveSeason({ ...input, ...run, seed: i + 1 });
    } catch (err) {
      failed = (err as Error).message;
      return;
    }
    took = (time?.now() ?? 0) - t;
    if (!best || lexLess(values(r), best.values)) {
      best = bestOf(r);
      show(r.games, step);
    } else onBest(null, step, steps);
  });
  if (!best) {
    if (setup.underway) return fillRest(setup, settings, locked, effort, onBest);
    throw new Error(failed);
  }
  if ((best as Best).proven) return "best";
  return time ? keepGoing(time, end!, input, effort, best, took, (games) => show(games, steps)) : "time";
}

/** Matchups for a season with divisions, night by night: each one's round robins, then (`first`) games between them. */
function divisionGames(setup: Setup, settings: Settings, plan: Plan, locked: Game[], seed: number): Meeting[] {
  const { teams: divisions, first } = plan.divided!;
  const { nights } = setup;
  const r = rng(seed);
  const at = new Map(nights.map((n, i) => [n.dayId, i]));
  const week = (i: number) => (nights[i] ? mondayOf(nights[i].date) : "");
  const cap = (i: number) => nights[i].slots.length * nights[i].places.length;
  const kept = locked
    .filter((g) => g.played !== "Cancelled" && plan.teams.includes(g.home) && plan.teams.includes(g.away))
    .map((g) => ({ night: at.get(g.night) ?? -9, home: g.home, away: g.away, week: week(at.get(g.night) ?? -1) }))
    .sort((a, b) => a.night - b.night);
  const own = divisions.reduce((n, d) => n + Math.floor(d.length / 2), 0);
  const busy = Math.max(...[...Map.groupBy(nights, (n) => mondayOf(n.date)).values()].map((l) => l.length));
  const made: (Meeting & { week: string })[] = [];
  let from = 0;
  if (!setup.underway && !kept.length && (settings.perWeek === null || settings.perWeek >= busy) && nights.every((_, i) => cap(i) >= own)) {
    // Room for every division's whole round each night
    const until = first ? Math.min(plan.divided!.nights, nights.length) : nights.length;
    const rounds = divisions.map((d) => {
      const order = d.map((t) => ({ t, k: r.next() })).sort((a, b) => a.k - b.k);
      return d.length < 2
        ? []
        : roundRobin(
            order.map((x) => x.t),
            { cycles: Math.ceil(until / roundsOf(d.length)) },
          ).map((x) => x.games);
    });
    for (; from < until; from++) {
      const out: string[] = [];
      divisions.forEach((d, k) => {
        const over = settings.meetings !== null && from >= settings.meetings * roundsOf(d.length);
        const games = over ? [] : (rounds[k][from] ?? []);
        for (const g of games) made.push({ night: from, week: week(from), home: g.home, away: g.away });
        if (!over && d.length % 2) out.push(d.find((t) => !games.some((g) => g.home === t || g.away === t))!);
      });
      // The teams left over in two divisions play each other
      for (let k = 0; first && k + 1 < out.length && own + k / 2 < cap(from); k += 2)
        made.push({ night: from, week: week(from), home: out[k], away: out[k + 1] });
    }
  }
  const here = (i: number) => kept.filter((g) => g.night === i).length;
  const left = nights.flatMap((n, i) =>
    i >= from && !nightOver(setup, n) && cap(i) > here(i) ? [{ night: i, room: cap(i) - here(i), week: week(i) }] : [],
  );
  const rest = matchupsLeft({
    ...{ teams: plan.teams, nights: left, meetings: settings.meetings, ranks: null, rng: r },
    kept: [...kept, ...made],
    perWeek: multiDay(nights) ? settings.perWeek : null,
    pairing: { of: setup.divisions!.of, only: first ? "first" : "own" },
  });
  return [...made, ...rest.games];
}

/** Drafts a season with divisions gets before the search: the matchups that keep the most of what was asked. */
const DRAFTS = 12;

/** The search for a season with divisions: matchups that keep them apart as asked, then the rules, giving none of that up. */
function divide(setup: Setup, settings: Settings, plan: Plan, locked: Game[], effort: Effort, onBest: OnBest, time?: Time): Ended {
  const end = time && time.now() + time.ms;
  const clash = issuesOf(setup, locked).find((i) => i.level === "error");
  if (clash) throw new Error(`Locked games: ${clash.text}`);
  const { spots, elsewhere } = split(setup, locked);
  const draft = (seed: number): Game[] => {
    const loose = [...spots, ...divisionGames(setup, settings, plan, locked, seed).map((g): Loose => ({ ...g, cell: -1, locked: false }))];
    const placed = fromLoose(setup, place(setup.nights, loose, apartSet(setup), QUICK_MOVES));
    const stay = locked.filter((g) => !elsewhere.includes(g));
    return sortGames(setup, [...withLocked(stay, placed), ...elsewhere]);
  };
  const judge = (games: Game[]) => search(setup, settings, plan, games, locked, { movesPerRule: 0 });
  const drafts = Array.from({ length: DRAFTS }, (_, i) => draft(i + 1));
  // Games off the season's nights, times or venues, or cancelled: the search can't hold those, so the draft stands
  const holds = !elsewhere.length && !locked.some((g) => g.played === "Cancelled") && !(setup.underway && multiDay(setup.nights));
  const plain = (): Ended => {
    if (drafts[0].length <= locked.length) throw new Error("There are no games left to add: every pair has met as often as you asked.");
    onBest(drafts[0], 1, 1);
    return "time";
  };
  if (!holds) return plain();
  let start: { games: Game[]; v: number[] };
  try {
    [start] = drafts.map((games) => ({ games, v: values(judge(games)) })).sort((a, b) => (lexLess(a.v, b.v) ? -1 : 1));
  } catch {
    // Played games it can't start from: a team twice in one night, say
    return plain();
  }
  const met = Map.groupBy(
    start.games.filter((g) => g.played !== "Cancelled"),
    (g) => pairKey(g.home, g.away),
  );
  const groupsOf = plan.divided!.first ? [plan.teams] : plan.divided!.teams;
  const unmet = groupsOf.some((d) =>
    d.some((a, i) => d.slice(i + 1).some((b) => (met.get(pairKey(a, b))?.length ?? 0) < (settings.meetings ?? 0))),
  );
  if (unmet)
    throw new Error(
      "The games don't all fit around the nights the season has. Add nights, times or venues, or have pairs play fewer times.",
    );
  if (start.games.length <= locked.length) throw new Error("There are no games left to add.");
  onBest(start.games, 0, EFFORTS.indexOf(effort) + 1);
  return refine(setup, settings, plan, start.games, locked, effort, onBest, 1, time, end);
}

/** One run of the search from a schedule, each week keeping the number of games it has there. */
function search(setup: Setup, settings: Settings, plan: Plan, games: Game[], locked: Game[], run: Partial<SolverInput>): SolverResult {
  const current = games.map((g) => toSolved(setup, plan, g));
  if (current.some((g) => !g)) throw new Error("A game isn't on one of the season's nights, times and venues.");
  return solveSeason(searchInput(setup, settings, plan, current as SolvedGame[], locked, run));
}
function searchInput(
  setup: Setup,
  settings: Settings,
  plan: Plan,
  current: SolvedGame[],
  locked: Game[],
  run: Partial<SolverInput>,
): SolverInput {
  const calendar = plan.calendar!;
  const count = calendar.games.map((_, w) => current.filter((g) => calendar.nights[g.week].week === w).length);
  return {
    ...solverInput(setup, settings, plan),
    calendar: { ...calendar, games: count },
    locked: locked.flatMap((g) => toSolved(setup, plan, g) ?? []),
    current,
    ...run,
  };
}

function refine(
  setup: Setup,
  settings: Settings,
  plan: Plan,
  start: Game[],
  locked: Game[],
  effort: Effort,
  onBest: OnBest,
  seed: number,
  time?: Time,
  end?: number,
): Ended {
  const levels = EFFORTS.slice(0, EFFORTS.indexOf(effort) + 1);
  const show = (games: SolvedGame[], step: number) => onBest(withLocked(locked, fromSolved(setup, games, locked)), step, levels.length);
  let best = bestOf(search(setup, settings, plan, start, locked, { movesPerRule: 0 }));
  let took = 0;
  levels.forEach((level, i) => {
    if (i && time && time.now() + 2 * took > end! + time.ms / 10) return;
    const t = time?.now() ?? 0;
    const r = search(setup, settings, plan, start, locked, { effort: level, seed: seed + i });
    took = (time?.now() ?? 0) - t;
    if (lexLess(values(r), best.values)) {
      best = bestOf(r);
      show(r.games, i + 1);
    } else onBest(null, i + 1, levels.length);
  });
  if (!time) return "time";
  const input = searchInput(
    setup,
    settings,
    plan,
    start.map((g) => toSolved(setup, plan, g)!),
    locked,
    {},
  );
  return keepGoing(time, end!, input, effort, best, took, (games) => show(games, levels.length));
}

/** Whether the full search can work around the games already played: only when they look like the start of one of its schedules. */
function solverTakes(setup: Setup, plan: Plan, locked: Game[]): boolean {
  if (!plan.shape) return false;
  const n = plan.teams.length;
  if (!plan.calendar && plan.perNight < Math.floor(n / 2)) return false;
  // It fills every night, so one that's over mustn't have room left
  const full = (night: Night) => Math.min(Math.floor(n / 2), night.slots.length * night.places.length);
  if (setup.nights.slice(0, plan.weeks).some((x) => nightOver(setup, x) && locked.filter((g) => g.night === x.dayId).length < full(x)))
    return false;
  return !lockProblem(setup, plan, locked) && locked.every((g) => g.played !== "Cancelled" && toSolved(setup, plan, g));
}

/**
 * The nights left of a season under way, around the games that stay: matchups night by night (mid-season.ts), then
 * times and venues. For Swiss, and for whatever the full search can't start from.
 */
function fillRest(setup: Setup, settings: Settings, locked: Game[], effort: Effort, onBest: OnBest): Ended {
  // Played games may clash with each other; that's history
  const clash = issuesOf(setup, locked).find((i) => i.level === "error");
  if (clash) throw new Error(`Locked games: ${clash.text}`);
  const { nights } = setup;
  const at = new Map(nights.map((n, i) => [n.dayId, i]));
  const week = (i: number) => (nights[i] ? mondayOf(nights[i].date) : "");
  const room = (n: Night) => n.slots.length * n.places.length - locked.filter((g) => g.night === n.dayId).length;
  let left = nights.flatMap((n, night) => (!nightOver(setup, n) && room(n) > 0 ? [{ night, room: room(n), week: week(night) }] : []));
  if (settings.swiss) left = left.slice(0, settings.swiss);
  if (!left.length) throw new Error("There are no game nights left to fill. Add dates in the season's settings.");
  const teams = setup.teams.map((t) => t.id);
  const kept = locked
    .filter((g) => g.played !== "Cancelled")
    .map((g) => ({ night: at.get(g.night) ?? -9, home: g.home, away: g.away, week: week(at.get(g.night) ?? -1) }))
    .filter((g) => teams.includes(g.home) && teams.includes(g.away))
    .sort((a, b) => a.night - b.night);
  // Against its own division or another, a team is matched by its place in its division
  const vs = setup.divisions && settings.swiss !== null ? (settings.swissVs ?? "own") : "anyone";
  const tables = vs === "anyone" ? [setup.underway!.ranked] : setup.underway!.tables!;
  const ranks = settings.swiss === null ? null : new Map(tables.flatMap((table) => table.map((t, i) => [t, i] as const)));
  const pairing = vs === "anyone" ? undefined : { of: setup.divisions!.of, only: vs as Pairing["only"] };
  const top = EFFORTS.indexOf(effort);
  let best: { games: Meeting[]; cost: number } | null = null;
  for (let seed = 1; seed <= 10 * 2 ** top; seed++) {
    const made = matchupsLeft({
      ...{ teams, ranks, kept, pairing, rng: rng(seed), meetings: settings.meetings, perWeek: multiDay(nights) ? settings.perWeek : null },
      nights: left.map((n) => ({ ...n })),
    });
    if (!best || made.cost < best.cost) best = made;
  }
  if (!best!.games.length) throw new Error("There are no games left to add: every pair has met as often as you asked.");
  const { spots, elsewhere } = split(setup, locked);
  const loose = [...spots, ...best!.games.map((g): Loose => ({ ...g, cell: -1, locked: false }))];
  const placed = fromLoose(setup, place(nights, loose, apartSet(setup), MOVES * 2 ** top));
  onBest(
    sortGames(setup, [
      ...withLocked(
        locked.filter((g) => !elsewhere.includes(g)),
        placed,
      ),
      ...elsewhere,
    ]),
    1,
    1,
  );
  return "time";
}

/** Locked games by night and cell, and those with no night, time or venue of this season's any more (played ones can be). */
function split(setup: Setup, locked: Game[]): { spots: Loose[]; elsewhere: Game[] } {
  const elsewhere: Game[] = [];
  const spots = locked.flatMap((g): Loose[] => {
    const night = setup.nights.findIndex((n) => n.dayId === g.night);
    const n = setup.nights[night];
    const slot = n?.slots.findIndex((s) => s.id === g.slot) ?? -1;
    const at = n?.places.findIndex((p) => p.key === g.place) ?? -1;
    if (slot >= 0 && at >= 0) return [{ night, home: g.home, away: g.away, cell: slot * n.places.length + at, locked: true }];
    elsewhere.push(g);
    return [];
  });
  return { spots, elsewhere };
}

/** Round-robin matchups around the locked games, night by night. */
function fill(setup: Setup, settings: Settings, plan: Plan, locked: Game[]): Loose[] {
  const mine = locked.map((g): Loose => {
    const night = setup.nights.findIndex((n) => n.dayId === g.night);
    const n = setup.nights[night];
    const cell = n.slots.findIndex((s) => s.id === g.slot) * n.places.length + n.places.findIndex((p) => p.key === g.place);
    return { night, home: g.home, away: g.away, cell, locked: true };
  });
  const room = setup.nights.map((n) => Math.min(Math.floor(plan.teams.length / 2), n.slots.length * n.places.length));
  const made = spread(plan.teams, room, settings.meetings, mine);
  if (made.left) throw new Error("There aren't enough nights left around the locked games. Unlock some and try again.");
  return made.games;
}

/** Games in the season */
const gamesIn = (plan: Plan) => (plan.calendar ? plan.needed : plan.games ? plan.games.length : plan.weeks * plan.perNight);

function dividedLine({ divided, weeks, calendar }: Plan): string {
  const { first, nights, meetings } = divided!;
  if (meetings !== null) {
    const often = meetings === 1 ? "once" : meetings === 2 ? "twice" : `${meetings} times`;
    return first ? `Each pair plays ${often}, starting with its own division.` : `Each pair in a division plays ${often}.`;
  }
  const unit = calendar!.games.length < weeks ? "night" : "week";
  const some = (n: number) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (!first) return `${some(weeks)}: every team plays only its own division.`;
  return weeks > nights
    ? `${some(weeks)}: ${nights} for each division to play itself once, then ${weeks - nights} with cross-division games.`
    : `${some(weeks)}: every team plays its own division.`;
}

/** What to know about a season with divisions before making its schedule: no room for the games asked for, or one done early. */
export function divisionNotes(setup: Setup, plan: Plan): string[] {
  const d = plan.divided;
  if (!d || !setup.divisions || plan.problems.length) return [];
  const unit = plan.calendar!.games.length < plan.weeks ? "nights" : "weeks";
  const out: string[] = [];
  if (d.first && plan.weeks <= d.nights)
    out.push(
      plan.weeks === d.nights
        ? `No room for cross-division games: finishing each division takes all ${d.nights} ${unit}.`
        : `No room for cross-division games: finishing each division takes ${d.nights} ${unit}, and the season has ${plan.weeks}.`,
    );
  const rounds = groups(setup.divisions, setup.teams).map((g) => ({
    name: g.division?.name,
    n: g.teams.length < 2 ? 0 : roundsOf(g.teams.length),
  }));
  const most = Math.max(...rounds.map((r) => r.n));
  const early = rounds.filter((r) => r.n && r.n < most).map((r) => r.name);
  if (early.length && plan.weeks > Math.min(...rounds.map((r) => r.n)))
    out.push(
      `${early.join(" and ")} ${early.length > 1 ? "have fewer teams, so they play" : "has fewer teams, so it plays"} rematches or ${early.length > 1 ? "sit" : "sits"} out while the biggest division finishes.`,
    );
  return out;
}

/** How often teams meet, as a fact (a short season means some pairs meet once less than others). */
export function meetingsLine(plan: Plan): string | null {
  if (plan.problems.length) return null;
  const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
  const teams = (n: number) => `${n} team${n === 1 ? "" : "s"}`;
  if (plan.divided) return dividedLine(plan);
  const n = plan.teams.length;
  const total = gamesIn(plan);
  const each = (2 * total) / n;
  let how: string;
  if (Number.isInteger(each)) {
    const q = Math.floor(each / (n - 1));
    const r = each % (n - 1);
    if (!r) how = `each team plays every other team ${times(q)}`;
    else if (q) how = `each team plays ${teams(r)} ${times(q + 1)} and ${teams(n - 1 - r)} ${times(q)}`;
    else how = `each team plays ${teams(r)} once and misses ${teams(n - 1 - r)}`;
  } else {
    const q = Math.floor(total / ((n * (n - 1)) / 2));
    how = q ? `every pair of teams meets ${times(q)} or ${times(q + 1)}` : "not every pair of teams meets";
  }
  // Several nights a week: the weeks are calendar weeks, not nights
  const weeks = plan.calendar ? plan.calendar.games.length : plan.weeks;
  const lines = [`${weeks} week${weeks === 1 ? "" : "s"}: ${how}.`];
  if (plan.calendar) {
    // The usual week: the fullest
    const each = (2 * Math.max(...plan.calendar.games)) / n;
    const [lo, hi] = [Math.floor(each), Math.ceil(each)];
    lines.push(lo === hi ? `Each team plays ${times(hi)} a week.` : `Each team plays ${lo} or ${hi} games a week.`);
  }
  return lines.join(" ");
}

/** Whether a game can still be added by hand that night: tonight too, though Generate leaves tonight alone. */
export const nightGone = (setup: Setup, night: Night) => !!setup.underway && night.date < setup.underway.today;

/**
 * The next game to add by hand: the first open time and court, from the given night on, with teams not yet playing.
 * Tonight only when it's the night given, or there's no room later.
 */
export function nextGame(setup: Setup, games: Game[], nightId?: string): Game | null {
  const from = Math.max(
    0,
    setup.nights.findIndex((n) => n.dayId === nightId),
  );
  const order = [...setup.nights.slice(from), ...setup.nights.slice(0, from)].filter((n) => !nightGone(setup, n));
  const tonight = (n: Night) => nightOver(setup, n) && n.dayId !== nightId;
  for (const night of [...order.filter((n) => !tonight(n)), ...order.filter(tonight)]) {
    const here = games.filter((g) => g.night === night.dayId);
    const spot = night.slots
      .flatMap((s) => night.places.map((p) => ({ slot: s.id, place: p.key })))
      .find((c) => !here.some((g) => g.slot === c.slot && g.place === c.place));
    if (!spot) continue;
    const [home, away] = freeFirst(setup, games, night.dayId);
    if (!away) return null;
    return { night: night.dayId, ...spot, home: home.id, away: away.id, locked: true };
  }
  return null;
}

/** The season's teams, those not yet playing that night first. */
export function freeFirst(setup: Setup, games: Game[], nightId: string): Team[] {
  const busy = new Set(games.filter((g) => g.night === nightId).flatMap((g) => [g.home, g.away]));
  return [...setup.teams].sort((a, b) => Number(busy.has(a.id)) - Number(busy.has(b.id)));
}

const IMPROVE_ROUNDS = 3;

/**
 * Works from the schedule as it is, keeping locked games; never returns a worse one. "timesOnly" when it could only move
 * times and courts (very different nights, or edits that broke the solver's own rules).
 */
export function improve(setup: Setup, settings: Settings, games: Game[], effort: Effort, onBest: OnBest, seed = 1, time?: Time): Ended {
  const end = time && time.now() + time.ms;
  const plan = planSeason(setup, settings);
  const locked = games.filter((g) => g.locked);
  const { elsewhere } = split(
    setup,
    games.filter((g) => g.played),
  );
  const spot = (g: Game) => `${g.night}|${g.slot}|${g.place}|${g.home}|${g.away}`;
  const exhibitions = new Set(games.filter((g) => g.exhibition).map(spot));
  // Games with a result come back exactly as they were
  const report: OnBest = (next, step, steps) => {
    if (!next) return onBest(next, step, steps);
    const out = keepIds(setup, games, next).map((g) => (exhibitions.has(spot(g)) ? { ...g, exhibition: true, locked: true } : g));
    if (!setup.underway) return onBest(out, step, steps);
    const stay = locked.filter((g) => !elsewhere.includes(g));
    onBest(sortGames(setup, [...withLocked(stay, out), ...elsewhere]), step, steps);
  };
  const solved = games.map((g) => toSolved(setup, plan, g));
  // Matched by the standings: the full search would change who plays whom
  const swiss = setup.underway && settings.swiss !== null;
  if (plan.divided && !swiss && !plan.problems.length && !(setup.underway && multiDay(setup.nights)) && solved.every((s) => s)) {
    try {
      // Games between divisions the settings don't allow (any more): a new draft with fewer replaces them
      const broken = (list: Game[]) => values(search(setup, settings, plan, list, locked, { movesPerRule: 0 }))[0];
      let from = games;
      if (broken(games)) {
        const fresh = Array.from({ length: DRAFTS }, (_, i) => {
          const loose = divisionGames(setup, settings, plan, locked, seed + i).map((g): Loose => ({ ...g, cell: -1, locked: false }));
          return fromLoose(setup, place(setup.nights, [...split(setup, locked).spots, ...loose], apartSet(setup), QUICK_MOVES));
        }).sort((a, b) => broken(a) - broken(b))[0];
        if (broken(fresh) < broken(games)) report((from = withLocked(locked, fresh)), 0, 1);
      }
      return refine(setup, settings, plan, from, locked, effort, report, seed, time, end);
    } catch {
      // An edit left a team twice in a night, say: move times and courts only
    }
  }
  if (!swiss && !plan.divided && plan.shape && solved.every((s) => s)) {
    let current = solved as SolvedGame[];
    const locks = games.flatMap((g, i) => (g.locked ? [current[i]] : []));
    const input = solverInput(setup, settings, plan);
    try {
      let took = 0;
      let best: Best | null = null;
      for (let k = 0; k < IMPROVE_ROUNDS && !best?.proven; k++) {
        const t = time?.now() ?? 0;
        if (k && time && t + took > end! + time.ms / 10) break;
        const r = solveSeason({ ...input, current, locked: locks, effort, seed: seed + k });
        took = (time?.now() ?? 0) - t;
        current = r.games;
        best = bestOf(r);
        report(fromSolved(setup, current, locked), k + 1, IMPROVE_ROUNDS);
      }
      if (best!.proven) return "best";
      if (!time) return "time";
      return keepGoing(time, end!, { ...input, locked: locks }, effort, best!, took, (next) =>
        report(fromSolved(setup, next, locked), IMPROVE_ROUNDS, IMPROVE_ROUNDS),
      );
    } catch {
      // An edit left something the solver can't start from (a team twice in a night, say): move times and courts only
    }
  }
  // Keeps every matchup and night; moves times and courts
  const loose = games
    .filter((g) => !elsewhere.includes(g))
    .map((g) => {
      const night = setup.nights.findIndex((n) => n.dayId === g.night);
      const n = setup.nights[night];
      if (!n) throw new Error("A game isn't on a game night. Give it one first.");
      const slot = n.slots.findIndex((s) => s.id === g.slot);
      const at = n.places.findIndex((p) => p.key === g.place);
      const cell = slot < 0 || at < 0 ? -1 : slot * n.places.length + at;
      return { night, home: g.home, away: g.away, cell, locked: !!g.locked && cell >= 0 };
    });
  report(fromLoose(setup, place(setup.nights, loose, apartSet(setup), MOVES * 2 ** EFFORTS.indexOf(effort))), 1, 1);
  return "timesOnly";
}

export { type Effort };

// ---------------------------------------------------------------------------
// Checking, reporting, saving
// ---------------------------------------------------------------------------
function asMatches(setup: Setup, games: Game[]): CheckMatch[] {
  return games.map((g, i) => {
    const w = setup.nights.findIndex((n) => n.dayId === g.night);
    const n = setup.nights[w];
    return {
      id: String(i),
      round: w < 0 ? null : w + 1,
      date: n?.date ?? null,
      time: n?.slots.find((s) => s.id === g.slot)?.time ?? null,
      court: g.place || null,
      home: g.home,
      away: g.away,
    };
  });
}

export interface Issue {
  kind: ScheduleIssue["kind"] | "unplaced";
  level: ScheduleIssue["level"];
  matchIds: string[];
  text: string;
  /** Every game in it is locked, so Improve can't fix it */
  stuck: boolean;
}

/** A pair of teams to keep apart, as team_conflicts stores it (team_a < team_b); null if it isn't two of this season's. */
export function conflictPair(teamIds: string[], a: unknown, b: unknown): [string, string] | null {
  if (typeof a !== "string" || typeof b !== "string") return null;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()].sort();
  return x !== y && teamIds.includes(x) && teamIds.includes(y) ? [x, y] : null;
}

/** Clash flags; matchIds are indexes into `games`. */
export function issuesOf(setup: Setup, games: Game[]): Issue[] {
  const teams = new Map(setup.teams.map((t) => [t.id, t]));
  const name = (id: string) => teams.get(id)?.name ?? "A team";
  const own = games.flatMap((g, i): Issue[] => {
    const night = setup.nights.find((n) => n.dayId === g.night);
    const who = `${name(g.home)} vs ${name(g.away)}`;
    const bad = (kind: Issue["kind"], text: string): Issue => ({ kind, level: "error", matchIds: [String(i)], text, stuck: !!g.locked });
    const missing = [
      !night && "a night",
      !night?.slots.some((s) => s.id === g.slot) && "a time",
      !night?.places.some((p) => p.key === g.place) && "a venue",
    ].filter(Boolean);
    return missing.length ? [bad("unplaced", `${who} needs ${missing[0]}.`)] : [];
  });
  return (
    [
      ...own,
      ...checkSchedule(asMatches(setup, games), { apart: apartSet(setup) }).map((i) => ({
        ...i,
        text: describeIssue(i, name),
        stuck: i.matchIds.every((m) => games[Number(m)].locked),
      })),
    ]
      // Between games already played it's history
      .filter((i) => !i.matchIds.every((m) => games[Number(m)].played))
  );
}

export function reportOf(setup: Setup, games: Game[]): (TeamReport & { byes: number })[] {
  const played = new Set(games.map((g) => g.night));
  const nights = setup.nights.filter((n) => played.has(n.dayId));
  const solved: SolvedGame[] = games.flatMap((g) => {
    const week = nights.findIndex((n) => n.dayId === g.night);
    const slot = nights[week]?.slots.findIndex((s) => s.id === g.slot) ?? -1;
    const court = nights[week]?.places.findIndex((p) => p.key === g.place) ?? -1;
    return week < 0 ? [] : [{ week, slot, court, home: g.home, away: g.away }];
  });
  const slots = Math.max(0, ...nights.map((n) => n.slots.length));
  const courts = Math.max(0, ...nights.map((n) => n.places.length));
  return scheduleReport(
    setup.teams.map((t) => t.id),
    nights.length,
    slots,
    courts,
    solved,
  ).map((r) => ({ ...r, byes: nights.length - r.played }));
}

/**
 * Games from the browser, checked against the season and the games already played (`played`, as saved: whatever the
 * browser says about those is dropped); throws a message fit to show.
 */
export function checkGames(setup: Setup, raw: unknown, played: Game[] = []): Game[] {
  if (!Array.isArray(raw) || raw.length > 3000) throw new Error("That isn't a schedule.");
  const teams = new Map(setup.teams.map((t) => [t.id, t]));
  const nights = new Map(setup.nights.map((n) => [n.dayId, n]));
  const done = new Set(played.map((g) => g.id));
  const mine = raw.filter((x) => !done.has((x as Game | null)?.id) || !(x as Game | null)?.id);
  const games = mine.map((x): Game => {
    const g = (x ?? {}) as Record<string, unknown>;
    const night = nights.get(g.night as string);
    if (!night) throw new Error("A game is on a date that isn't a game night. Reload and try again.");
    if (!night.slots.some((s) => s.id === g.slot)) throw new Error(`A game on ${night.date} needs a time.`);
    if (!night.places.some((p) => p.key === g.place)) throw new Error(`A game on ${night.date} needs a venue.`);
    const home = teams.get(g.home as string);
    const away = teams.get(g.away as string);
    if (!home || !away) throw new Error("A game has a team that isn't in this season.");
    if (home === away) throw new Error(`${home.name} can't play itself.`);
    return {
      id: typeof g.id === "string" ? g.id : undefined,
      night: night.dayId,
      slot: g.slot as string,
      place: g.place as string,
      home: home.id,
      away: away.id,
      locked: g.locked === true || g.exhibition === true,
      ...(g.exhibition === true && { exhibition: true }),
    };
  });
  const error = issuesOf(setup, [...games, ...played]).find((i) => i.level === "error");
  if (error) throw new Error(error.text);
  return games;
}

/** Checked games as save_schedule takes them. */
export function saveRows(setup: Setup, games: Game[], timeZone: string) {
  return games.map((g) => {
    const round = setup.nights.findIndex((n) => n.dayId === g.night) + 1;
    const night = setup.nights[round - 1];
    return {
      id: g.id,
      day_id: night.dayId,
      round,
      court_id: night.places.find((p) => p.key === g.place)!.courtId,
      // A park has no court to name the venue
      venue_id: g.place.startsWith("park:") ? g.place.slice(5) : null,
      slot_id: g.slot,
      starts_at: zonedInstant(night.date, night.slots.find((s) => s.id === g.slot)!.time, timeZone).toISOString(),
      home_team_id: g.home,
      away_team_id: g.away,
      exhibition: !!g.exhibition,
    };
  });
}
