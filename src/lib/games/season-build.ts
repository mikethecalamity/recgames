/**
 * The glue between a season (teams, nights, each night's times and places) and the schedule generator. Pure.
 *
 * One group of teams and nights that share a shape go straight to solveSeason (a night's 1st time and court are the
 * solver's slot 0 and court 0, whatever the clock says that day). Divisions, or nights too different to share a shape,
 * take the simpler way: round-robin pairings, then games placed into each night's own times and places.
 */
import { lexLess } from "./anneal";
import { checkSchedule, describeIssue, type CheckMatch, type ScheduleIssue } from "./check-schedule";
import { mondayOf, weekday } from "./dates";
import { zonedInstant } from "./links";
import type { Calendar } from "./multi-day";
import { roundRobin } from "./round-robin";
import {
  EFFORTS,
  EFFORT_LABELS,
  RANKED,
  withSoft,
  scheduleReport,
  solveSeason,
  type Effort,
  type LineupGame,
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
  division: string | null;
}
export interface Setup {
  teams: Team[];
  hasDivisions: boolean;
  nights: Night[];
  apart: [string, string][];
  requests: { team: string; kind: "bye" | "early" | "late"; date: string | null; priority: number }[];
}
export interface Settings {
  /** Times each pair plays; null = fill every night */
  meetings: number | null;
  mirror: boolean;
  rules: RankedRule[];
  /** Games a week for each team, with more than one game night a week; null = whatever the room gives */
  perWeek: number | null;
  /** How long to try */
  effort: Effort;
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
}

export const DEFAULT_SETTINGS: Settings = { meetings: null, mirror: false, rules: [...RANKED], perWeek: null, effort: "high" };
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
    mirror: o.mirror === true,
    rules,
    perWeek: PER_WEEK.includes(o.perWeek as number) ? (o.perWeek as number) : null,
    effort: EFFORTS.includes(o.effort as Effort) ? (o.effort as Effort) : DEFAULT_SETTINGS.effort,
  };
}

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
        const name = v.nickname || v.name;
        const names = [v.name, ...(v.nickname ? [v.nickname] : [])];
        if (!v.courts.length) return [{ key: `park:${v.id}`, courtId: null, label: name, venue: names }];
        return courts.flatMap(({ court_id }) => {
          const c = v.courts.find((x) => x.id === court_id);
          const label = venues.length > 1 ? `${name} ${c?.name}` : c?.name;
          return c ? [{ key: c.id, courtId: c.id, label: label!, venue: names, court: c.name }] : [];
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
  groups: { teams: string[]; weeks: number; perNight: number }[];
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
}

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

export function planSeason(setup: Setup, settings: Settings): Plan {
  const problems: Problem[] = [];
  const byDivision = setup.hasDivisions ? Map.groupBy(setup.teams, (t) => t.division) : new Map([[null, setup.teams]]);
  const loose = setup.hasDivisions ? (byDivision.get(null)?.length ?? 0) : 0;
  if (loose) problems.push({ text: `${loose} team${loose === 1 ? " isn't" : "s aren't"} in a division.`, page: "teams" });
  if (setup.hasDivisions) byDivision.delete(null);
  const lists = [...byDivision.values()].map((l) => l.map((t) => t.id));
  if (setup.teams.length < 2) problems.push({ text: "Add at least 2 teams.", page: "teams" });
  else if (lists.some((l) => l.length < 2)) problems.push({ text: "Every division needs at least 2 teams.", page: "teams" });

  const { nights } = setup;
  if (!nights.length) problems.push({ text: "No game nights yet: set the season's dates.", page: "settings" });
  if (nights.some((n) => !n.slots.length)) problems.push({ text: "Add time slots.", page: "venues" });
  if (nights.some((n) => !n.places.length)) problems.push({ text: "Pick a venue and its courts.", page: "venues" });
  const ready = !problems.length;

  const cap = (n: Night) => n.slots.length * n.places.length;
  const need = lists.reduce((sum, l) => sum + Math.floor(l.length / 2), 0);
  const pairsOf = (n: number) => (n * (n - 1)) / 2;
  const room = nights.reduce((sum, n) => sum + Math.min(cap(n), need), 0);
  let needed = settings.meetings === null ? room : lists.reduce((s, l) => s + settings.meetings! * pairsOf(l.length), 0);
  let shape: Plan["shape"] = null;
  let games: Loose[] | null = null;
  let weeks = 0;
  let sitOuts = false;
  let groups = lists.map((teams) => ({ teams, weeks: 0, perNight: Math.floor(teams.length / 2) }));
  const short = (w: number) =>
    problems.push({
      text: `That takes ${w > nights.length ? "more" : w} nights than the season's ${nights.length} have room for. Add nights, times or courts, or have pairs play fewer times.`,
      page: "settings",
    });

  // Divisions keep the night-by-night way below (shortcut: no weekly counts or day split for them)
  let calendar: Calendar | null = null;
  if (ready && lists.length === 1 && multiDay(nights)) {
    const n = lists[0].length;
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
        text: `${n} teams playing ${k} game${k === 1 ? "" : "s"} a week needs ${Math.floor((n * k) / 2)} games, and a week has room for ${room1}. Add times or courts, or lower games per week.`,
        page: "venues",
      });
    }
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    needed = settings.meetings === null ? sum(perWeek) : settings.meetings * pairsOf(n);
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
    groups = [{ teams: lists[0], weeks: games.length, perNight: Math.floor(n / 2) }];
    if (settings.mirror) {
      const same = (a: Night, b?: Night) => !!b && a.slots.length === b.slots.length && a.places.length === b.places.length;
      const [first, last] = [used[0], used.at(-1)!];
      if (games.length < 2 || needed - games.at(-1)! < pairsOf(n)) {
        problems.push({ text: "A final week that repeats week 1 needs every pair to meet before it: turn it off, or play more weeks." });
      } else if (first.length !== last.length || games[0] !== games.at(-1) || !first.every((x, i) => same(x, last[i]))) {
        problems.push({ text: "“Final week repeats week 1” needs both weeks to have the same nights: turn it off." });
      }
    }
  } else if (ready && lists.length === 1) {
    const teams = lists[0];
    const full = Math.floor(teams.length / 2);
    const fits = nights.map((n) => Math.min(full, cap(n)));
    const total = settings.meetings === null ? null : settings.meetings * pairsOf(teams.length);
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
    groups = [{ teams, weeks, perNight: k }];
  } else if (ready) {
    groups = groups.map((g) => ({
      ...g,
      weeks: settings.meetings === null ? nights.length : settings.meetings * roundsOf(g.teams.length),
    }));
    weeks = Math.max(...groups.map((g) => g.weeks));
    const minCap = Math.min(...nights.slice(0, weeks).map(cap));
    if (weeks > nights.length) short(weeks);
    if (minCap < need) {
      problems.push({
        text: `Divisions need ${need} games a night, and a night only has room for ${minCap}. Add times or courts.`,
        page: "venues",
      });
    }
  }

  if (ready && settings.mirror && !calendar) {
    if (sitOuts) {
      problems.push({ text: "“Final week repeats week 1” can't be used when there isn't room for every team each night: turn it off." });
    } else if (groups.some((g) => g.weeks <= roundsOf(g.teams.length))) {
      problems.push({ text: "A final week that repeats week 1 needs every pair to meet before it: turn it off, or play more weeks." });
    }
  }
  return { problems, groups, weeks, needed, room, shape, games, calendar };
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
  const teams = plan.groups[0].teams;
  const sitting = teams.length % 2 === 1 || plan.groups[0].perNight < Math.floor(teams.length / 2);
  return {
    teams,
    weeks: plan.weeks,
    slots: plan.shape!.slots,
    courts: plan.shape!.courts,
    mirrorFinalWeek: settings.mirror,
    ...(plan.calendar && { calendar: plan.calendar }),
    keepApart: setup.apart.filter(([a, b]) => a !== b && teams.includes(a) && teams.includes(b)),
    rules: withSoft(settings.rules),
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

function pairings(settings: Settings, plan: Plan): Loose[] {
  return plan.groups.flatMap(({ teams, weeks }) => {
    const per = roundsOf(teams.length);
    const rounds = roundRobin(teams, { cycles: Math.ceil(weeks / per) }).map((r) => r.games);
    if (settings.mirror && weeks > per) {
      // Week 1's matchups go in the final week, home and away flipped
      const key = (games: { home: string; away: string }[]) =>
        games
          .map((g) => pairKey(g.home, g.away))
          .sort()
          .join();
      const from = Math.floor((weeks - 1) / per) * per;
      const j = rounds.findIndex((r, i) => i >= from && key(r) === key(rounds[0]));
      if (j >= 0) {
        rounds[j] = rounds[weeks - 1];
        rounds[weeks - 1] = rounds[0].map((g) => ({ home: g.away, away: g.home }));
      }
    }
    return rounds.slice(0, weeks).flatMap((games, night) => games.map((g) => ({ night, ...g, cell: -1, locked: false })));
  });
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
    const group = plan.groups.find((x) => x.teams.includes(g.home));
    // With several nights a week, multi-day.ts weighs rematches itself
    if (!group || plan.calendar) continue;
    const per = roundsOf(group.teams.length);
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
 * With week 1 (partly) locked and the final week repeating it, the solver is given whole week 1 lineups: the locked games,
 * plus each way of pairing up everyone else in the free spots. One entry per set of matchups.
 */
function weekOnes(teams: string[], games: number, shape: NonNullable<Plan["shape"]>, locked: SolvedGame[]): LineupGame[][] {
  const mine = locked.map(({ slot, court, home, away }) => ({ slot, court, home, away }));
  const free = Array.from({ length: shape.slots * shape.courts }, (_, c) => ({
    slot: Math.floor(c / shape.courts),
    court: c % shape.courts,
  })).filter((c) => !mine.some((g) => g.slot === c.slot && g.court === c.court));
  const rest = teams.filter((t) => !mine.some((g) => g.home === t || g.away === t));
  const out: LineupGame[][] = [];
  const pair = (left: string[], made: LineupGame[]) => {
    if (out.length >= 15) return;
    if (mine.length + made.length === games) return void out.push([...mine, ...made]);
    const [first, ...others] = left;
    for (const o of others) {
      pair(
        others.filter((t) => t !== o),
        [...made, { ...free[made.length], home: first, away: o }],
      );
    }
    // With an odd count someone sits out
    if (left.length % 2) pair(others, made);
  };
  pair(rest, []);
  return out;
}

/** Under a mirror a game locked in the final week is the same as its flip locked in week 1. */
function inWeekOne(locks: SolvedGame[], weeks: number, shape: NonNullable<Plan["shape"]>): SolvedGame[] {
  const flipped = locks.map((g) =>
    g.week === weeks - 1 ? { week: 0, slot: shape.slots - 1 - g.slot, court: shape.courts - 1 - g.court, home: g.away, away: g.home } : g,
  );
  return [...new Map(flipped.map((g) => [JSON.stringify([g.week, g.slot, g.court, g.home, g.away]), g])).values()];
}

/** The solver's input with the locked games in it: one per set of week 1 matchups that could be tried. */
function withLocks(input: SolverInput, shape: NonNullable<Plan["shape"]>, games: number, locks: SolvedGame[]): SolverInput[] {
  if (!input.mirrorFinalWeek) return [{ ...input, locked: locks }];
  const unique = inWeekOne(locks, input.weeks, shape);
  const first = unique.filter((g) => g.week === 0);
  const locked = unique.filter((g) => g.week > 0);
  if (!first.length) return [{ ...input, locked }];
  const firstWeek = weekOnes(input.teams, games, shape, first);
  if (!firstWeek.length) throw new Error("Week 1's locked games, with the final week's flipped, give a team two games. Unlock one.");
  return firstWeek.map((lineup) => ({ ...input, firstWeek: [lineup], locked }));
}

/** How long each effort searches, in seconds. */
export const EFFORT_SECONDS: Record<Effort, number> = { low: 30, medium: 45, high: 120, xhigh: 300, max: 600 };

/** A time budget and the clock it's measured on. Without one the search stops after its usual runs. */
export interface Time {
  ms: number;
  now: () => number;
}

interface Best {
  values: number[];
  games: SolvedGame[];
}

/**
 * The rest of the budget: fresh seeds, taking turns with improving the best so far. No round starts that would, going by
 * the last of its kind, run more than a tenth past the end.
 */
function keepGoing(
  time: Time,
  end: number,
  input: SolverInput,
  effort: Effort,
  best: Best,
  roundMs: number,
  found: (games: SolvedGame[]) => void,
) {
  const took = [roundMs, roundMs];
  for (let k = 0; best.values.some((v) => v > 0); k++) {
    const t = time.now();
    if (t + took[k % 2] > end + time.ms / 10) return;
    try {
      const r = solveSeason({ ...input, effort, seed: 100 + k, ...(k % 2 && { current: best.games }) });
      if (lexLess(values(r), best.values)) {
        best.values = values(r);
        best.games = r.games;
        found(r.games);
      }
    } catch {
      // This seed found no way; the next may
    }
    took[k % 2] = time.now() - t;
  }
}

/**
 * A new schedule. Calls onBest with a quick first one, then each better result: from each effort level up to the one
 * picked, then from more seeds until the time is up, so the caller can stop at any time and keep the last. Locked games
 * stay as they are and the rest is filled in around them.
 */
export function generate(setup: Setup, settings: Settings, locked: Game[], effort: Effort, onBest: OnBest, time?: Time): void {
  const end = time && time.now() + time.ms;
  const plan = planSeason(setup, settings);
  if (plan.problems.length) throw new Error(plan.problems[0].text);
  const stuck = lockProblem(setup, plan, locked);
  if (stuck) throw new Error(stuck);
  const apart = apartSet(setup);
  const top = EFFORTS.indexOf(effort);
  const full = !!plan.calendar || plan.groups.every((g) => g.perNight === Math.floor(g.teams.length / 2));
  const locks = locked.map((g) => toSolved(setup, plan, g));
  // The solver can't hold locks when teams sit out for lack of room, or at times and courts only some nights have
  // shortcut: this path (divisions, very different nights) is one pass and doesn't use the whole time budget
  if (!plan.shape || (locked.length && (!full || locks.some((g) => !g)))) {
    const loose = locked.length ? fill(setup, settings, plan, locked) : (plan.games ?? pairings(settings, plan));
    onBest(withLocked(locked, fromLoose(setup, place(setup.nights, loose, apart, MOVES * 2 ** top))), 1, 1);
    return;
  }
  const steps = top + 1;
  const need = Math.floor(plan.groups[0].teams.length / 2);
  const drafted = !plan.calendar && !settings.mirror && !locked.length && plan.shape.slots * plan.shape.courts >= need;
  if (drafted) onBest(fromLoose(setup, place(setup.nights, pairings(settings, plan), apart, MOVES)), 0, steps);
  const input = solverInput(setup, settings, plan);
  let inputs = plan.calendar ? [{ ...input, locked: locks as SolvedGame[] }] : withLocks(input, plan.shape, need, locks as SolvedGame[]);
  let best: Best | null = null;
  let failed = "";
  let took = 0;
  const runs: Partial<SolverInput>[] = EFFORTS.slice(0, steps).map((e) => ({ effort: e }));
  // With no draft to show (locks, or a mirrored final week), a very short run goes first
  if (!drafted && time) runs.unshift({ movesPerRule: QUICK_MOVES });
  const show = (games: SolvedGame[], step: number) => onBest(withLocked(locked, fromSolved(setup, games, locked)), step, steps);
  runs.forEach((run, i) => {
    // A harder level takes about twice the one before: skip it rather than run far past the time
    if (best && time && time.now() + 2 * took > end! + time.ms / 10) return;
    const step = Math.max(0, i + steps - runs.length) + 1;
    for (const input of inputs) {
      const t = time?.now() ?? 0;
      let r: SolverResult;
      try {
        r = solveSeason({ ...input, ...run, seed: i + 1 });
      } catch (err) {
        failed = (err as Error).message;
        continue;
      }
      took = (time?.now() ?? 0) - t;
      inputs = [input]; // the one that works is kept for the harder efforts
      if (!best || lexLess(values(r), best.values)) {
        best = { values: values(r), games: r.games };
        show(r.games, step);
      } else onBest(null, step, steps);
      break;
    }
  });
  if (!best) throw new Error(failed);
  if (time) keepGoing(time, end!, inputs[0], effort, best, took, (games) => show(games, steps));
}

/** Round-robin matchups around the locked games, night by night. */
function fill(setup: Setup, settings: Settings, plan: Plan, locked: Game[]): Loose[] {
  if (settings.mirror) throw new Error("“Final week repeats week 1” can't be kept around these locked games: turn it off and try again.");
  const mine = locked.map((g): Loose => {
    const night = setup.nights.findIndex((n) => n.dayId === g.night);
    const n = setup.nights[night];
    const cell = n.slots.findIndex((s) => s.id === g.slot) * n.places.length + n.places.findIndex((p) => p.key === g.place);
    return { night, home: g.home, away: g.away, cell, locked: true };
  });
  return plan.groups.flatMap((group) => {
    const room = setup.nights.map((n) => Math.min(Math.floor(group.teams.length / 2), n.slots.length * n.places.length));
    const made = spread(
      group.teams,
      room,
      settings.meetings,
      mine.filter((g) => group.teams.includes(g.home)),
    );
    if (made.left) throw new Error("There aren't enough nights left around the locked games. Unlock some and try again.");
    return made.games;
  });
}

/** How often teams meet, as a fact (a short season means some pairs meet once less than others). */
export function meetingsLine(plan: Plan): string | null {
  if (plan.problems.length) return null;
  const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
  const teams = (n: number) => `${n} team${n === 1 ? "" : "s"}`;
  const lines = plan.groups.map(({ teams: list, weeks, perNight }) => {
    const n = list.length;
    const total = plan.calendar ? plan.needed : plan.games ? plan.games.length : weeks * perNight;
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
    return `${weeks} week${weeks === 1 ? "" : "s"}: ${how}.`;
  });
  if (plan.calendar) {
    // The usual week: the fullest
    const each = (2 * Math.max(...plan.calendar.games)) / plan.groups[0].teams.length;
    const [lo, hi] = [Math.floor(each), Math.ceil(each)];
    lines.push(lo === hi ? `Each team plays ${times(hi)} a week.` : `Each team plays ${lo} or ${hi} games a week.`);
  }
  return [...new Set(lines)].join(" ");
}

/** The next game to add by hand: the first open time and court, from the given night on, with teams not yet playing. */
export function nextGame(setup: Setup, games: Game[], nightId?: string): Game | null {
  const from = Math.max(
    0,
    setup.nights.findIndex((n) => n.dayId === nightId),
  );
  for (const night of [...setup.nights.slice(from), ...setup.nights.slice(0, from)]) {
    const here = games.filter((g) => g.night === night.dayId);
    const spot = night.slots
      .flatMap((s) => night.places.map((p) => ({ slot: s.id, place: p.key })))
      .find((c) => !here.some((g) => g.slot === c.slot && g.place === c.place));
    if (!spot) continue;
    const teams = freeFirst(setup, games, night.dayId);
    const home = teams[0];
    const away = teams.find((t) => t !== home && (!setup.hasDivisions || t.division === home.division));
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
 * Works from the schedule as it is, keeping locked games; never returns a worse one. Returns false when it could only
 * move times and courts (divisions, very different nights, or edits that broke the solver's own rules).
 */
export function improve(setup: Setup, settings: Settings, games: Game[], effort: Effort, onBest: OnBest, seed = 1, time?: Time): boolean {
  const end = time && time.now() + time.ms;
  const report: OnBest = (next, step, steps) => onBest(next && keepIds(setup, games, next), step, steps);
  const plan = planSeason(setup, settings);
  const locked = games.filter((g) => g.locked);
  const solved = games.map((g) => toSolved(setup, plan, g));
  if (plan.shape && solved.every((s) => s)) {
    let current = solved as SolvedGame[];
    const locks = games.flatMap((g, i) => (g.locked ? [current[i]] : []));
    const input = solverInput(setup, settings, plan);
    const kept = settings.mirror && !plan.calendar ? inWeekOne(locks, plan.weeks, plan.shape) : locks;
    try {
      let took = 0;
      let scores: number[] = [];
      for (let k = 0; k < IMPROVE_ROUNDS; k++) {
        const t = time?.now() ?? 0;
        if (k && time && t + took > end! + time.ms / 10) break;
        const r = solveSeason({ ...input, current, locked: kept, effort, seed: seed + k });
        took = (time?.now() ?? 0) - t;
        current = r.games;
        scores = values(r);
        report(fromSolved(setup, current, locked), k + 1, IMPROVE_ROUNDS);
      }
      if (time) {
        keepGoing(time, end!, { ...input, locked: kept }, effort, { values: scores, games: current }, took, (next) =>
          report(fromSolved(setup, next, locked), IMPROVE_ROUNDS, IMPROVE_ROUNDS),
        );
      }
      return true;
    } catch {
      // An edit left something the solver can't start from (a team twice in a night, say): move times and courts only
    }
  }
  // Keeps every matchup and night; moves times and courts
  const loose = games.map((g) => {
    const night = setup.nights.findIndex((n) => n.dayId === g.night);
    const n = setup.nights[night];
    if (!n) throw new Error("A game isn't on a game night. Give it one first.");
    const slot = n.slots.findIndex((s) => s.id === g.slot);
    const at = n.places.findIndex((p) => p.key === g.place);
    const cell = slot < 0 || at < 0 ? -1 : slot * n.places.length + at;
    return { night, home: g.home, away: g.away, cell, locked: !!g.locked && cell >= 0 };
  });
  report(fromLoose(setup, place(setup.nights, loose, apartSet(setup), MOVES * 2 ** EFFORTS.indexOf(effort))), 1, 1);
  return false;
}

export { EFFORT_LABELS, EFFORTS, type Effort };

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
  kind: ScheduleIssue["kind"] | "unplaced" | "divisions";
  level: ScheduleIssue["level"];
  matchIds: string[];
  text: string;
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
    const bad = (kind: Issue["kind"], text: string): Issue => ({ kind, level: "error", matchIds: [String(i)], text });
    const missing = [
      !night && "a night",
      !night?.slots.some((s) => s.id === g.slot) && "a time",
      !night?.places.some((p) => p.key === g.place) && "a court",
    ].filter(Boolean);
    return [
      ...(missing.length ? [bad("unplaced", `${who} needs ${missing[0]}.`)] : []),
      ...(setup.hasDivisions && teams.get(g.home)?.division !== teams.get(g.away)?.division
        ? [bad("divisions", `${who} are in different divisions.`)]
        : []),
    ];
  });
  return [
    ...own,
    ...checkSchedule(asMatches(setup, games), { apart: apartSet(setup) }).map((i) => ({ ...i, text: describeIssue(i, name) })),
  ];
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

/** Games from the browser, checked against the season; throws a message fit to show. */
export function checkGames(setup: Setup, raw: unknown): Game[] {
  if (!Array.isArray(raw) || raw.length > 3000) throw new Error("That isn't a schedule.");
  const teams = new Map(setup.teams.map((t) => [t.id, t]));
  const nights = new Map(setup.nights.map((n) => [n.dayId, n]));
  const games = raw.map((x): Game => {
    const g = (x ?? {}) as Record<string, unknown>;
    const night = nights.get(g.night as string);
    if (!night) throw new Error("A game is on a date that isn't a game night. Reload and try again.");
    if (!night.slots.some((s) => s.id === g.slot)) throw new Error(`A game on ${night.date} needs a time.`);
    if (!night.places.some((p) => p.key === g.place)) throw new Error(`A game on ${night.date} needs a court.`);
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
      locked: g.locked === true,
    };
  });
  const error = issuesOf(setup, games).find((i) => i.level === "error");
  if (error) throw new Error(error.text);
  return games;
}

/** Checked games as save_schedule takes them. */
export function saveRows(setup: Setup, games: Game[], timeZone: string) {
  const division = new Map(setup.teams.map((t) => [t.id, t.division]));
  return games.map((g) => {
    const round = setup.nights.findIndex((n) => n.dayId === g.night) + 1;
    const night = setup.nights[round - 1];
    return {
      id: g.id,
      day_id: night.dayId,
      round,
      division_id: division.get(g.home) ?? null,
      court_id: night.places.find((p) => p.key === g.place)!.courtId,
      // A park has no court to name the venue
      venue_id: g.place.startsWith("park:") ? g.place.slice(5) : null,
      slot_id: g.slot,
      starts_at: zonedInstant(night.date, night.slots.find((s) => s.id === g.slot)!.time, timeZone).toISOString(),
      home_team_id: g.home,
      away_team_id: g.away,
    };
  });
}
