/**
 * The season schedule generator. Meets the league's scheduling rules one at a time, in priority order, the way
 * BVLA's CP-SAT solver does (docs/bvla-scheduler): each rule is pushed as low as it will go, then kept there while the
 * next rule is worked on. A rule lower down never gives way to one above it.
 *
 * Hard rules hold by construction:
 * - every team plays once a week (or sits out once a cycle, with an odd team count),
 * - strict round robin: every pair meets once per cycle before any rematch (a short last cycle has no repeats),
 * - week 1 uses one of the locked lineups, and the final week is its mirror (time, court and home/away flipped).
 * Leagues where teams sit out every week (more teams than courts and times) use partial-nights.ts; full nights also
 * try full-nights.ts. The best schedule by rule order wins.
 *
 * Ranked rules (default order, after BVLA's playbook):
 *   no_rematch_b2b    the same two teams in back-to-back weeks (across cycles)
 *   bye_balance       byes shared evenly (when teams sit out: an odd count, or more teams than courts and times)
 *   bye_b2b           a team sitting out back-to-back weeks
 *   bye_requests      a team's own request to sit out a given week (by priority)
 *   bye_halves        byes spread over the season: one in each half (or third…)
 *   bye_spacing       a team's byes as far apart as possible
 *   time_split        each team's games spread evenly over the time slots (7/7 over 14 weeks)
 *   court_split       …and over the courts
 *   keep_apart        team conflicts: two teams (a shared coach, or players who can't play at the same time) playing at the
 *                     same time, except when they play each other
 *   time_streaks      three weeks running in the same time slot
 *   time_b2b          two weeks running in the same time slot
 *   court_streaks     three weeks running on the same court
 *   court_b2b         two weeks running on the same court
 *   home_away         home and away within one of even
 *   dated_requests    requests for one night: an early or a late game (by priority)
 *   season_requests   requests for the whole season: early or late games
 *
 * Pure and seeded: the same input and seed give the same schedule. Runs in a browser worker or on the server.
 */

import { annealByRule, lexLess } from "./anneal";
import { byeCounts } from "./byes";
import { recourt, solveFullNights } from "./full-nights";
import { solvePartialNights } from "./partial-nights";

export const RULES = [
  "no_rematch_b2b",
  "bye_balance",
  "bye_b2b",
  "bye_requests",
  "bye_halves",
  "bye_spacing",
  "time_split",
  "court_split",
  "keep_apart",
  "time_streaks",
  "time_b2b",
  "court_streaks",
  "court_b2b",
  "home_away",
  "dated_requests",
  "season_requests",
] as const;
export type Rule = (typeof RULES)[number];

export const RULE_LABELS: Record<Rule, string> = {
  no_rematch_b2b: "No rematch in back-to-back weeks",
  bye_balance: "Byes shared evenly",
  bye_b2b: "No byes in back-to-back weeks",
  bye_requests: "Requested byes",
  bye_halves: "Byes spread over the season",
  bye_spacing: "Byes as far apart as possible",
  time_split: "Even early and late games",
  court_split: "Even games on each court",
  keep_apart: "Team conflicts",
  time_streaks: "No 3 weeks running at the same time",
  time_b2b: "Fewest back-to-back weeks at the same time",
  court_streaks: "No 3 weeks running on the same court",
  court_b2b: "Fewest back-to-back weeks on the same court",
  home_away: "Even home and away",
  dated_requests: "Requests for a night",
  season_requests: "Requests for the season",
};

/** How hard the solver searches. Max is the full search; each step down does about half the work. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];
export const EFFORT_LABELS: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };
const EFFORT_MOVES: Record<Effort, number> = { low: 3_750, medium: 7_500, high: 15_000, xhigh: 30_000, max: 60_000 };

/** One game in a lineup: the cell is slot * courts + court (slot 0 = earliest, court 0 = first court). */
export interface LineupGame {
  slot: number;
  court: number;
  home: string;
  away: string;
}

export interface TeamRequest {
  team: string;
  kind: "bye" | "early" | "late";
  /** 0-based week; omit for the whole season (early or late only) */
  week?: number;
  /** 1 = most important */
  priority?: number;
}

export interface SolverInput {
  /** Team ids, in the order the lineups and requests use */
  teams: string[];
  weeks: number;
  slots: number;
  courts: number;
  /** Week 1 lineups to choose from (same matchups in each; the solver picks the layout). */
  firstWeek?: LineupGame[][];
  /** The final week is week 1 mirrored: same matchups, time, court and home/away flipped. */
  mirrorFinalWeek?: boolean;
  /** Team pairs that shouldn't play at the same time (from player conflict rules) */
  keepApart?: [string, string][];
  requests?: TeamRequest[];
  /** Rule order; rules left out aren't worked on. Default: RULES. */
  rules?: Rule[];
  seed?: number;
  /** How hard to search (default max). */
  effort?: Effort;
  /** Games that can't change: each stays in its week, at its time, on its court, with the same home team. */
  locked?: SolvedGame[];
  /**
   * A schedule to improve, instead of starting over: the search starts from it and returns it unchanged unless it
   * finds one better by rule order. Run it again, with a new seed, to keep improving. Its locked games must be where
   * it has them. `restarts` doesn't apply.
   */
  current?: SolvedGame[];
  /** Search moves per rule, in place of `effort` (tests and benchmarks). */
  movesPerRule?: number;
  /** Independent starts; the best by rule order is kept (default 1). */
  restarts?: number;
}

export interface SolvedGame {
  /** 0-based week */
  week: number;
  slot: number;
  court: number;
  home: string;
  away: string;
}

export interface SolverResult {
  games: SolvedGame[];
  byes: { week: number; team: string }[];
  /** Each rule's count (0 = fully met), in rule order */
  scores: { rule: Rule; value: number }[];
  /** Index of the week 1 lineup used */
  firstWeekLayout: number | null;
}

// ---------------------------------------------------------------------------
// Seeded random numbers (mulberry32)
// ---------------------------------------------------------------------------
export type Rng = ReturnType<typeof rng>;

function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n: number) => Math.floor(next() * n) };
}

// ---------------------------------------------------------------------------
// The problem, prepared
// ---------------------------------------------------------------------------
/** @internal shared with full-nights.ts */
export interface Problem {
  n: number; // teams
  v: number; // vertices: n, plus a bye vertex when n is odd
  bye: number; // the bye vertex (-1 when n is even)
  weeks: number;
  slots: number;
  courts: number;
  cells: number;
  games: number; // games a week
  partial: boolean; // more teams than the courts and times hold
  rounds: number; // rounds a cycle
  /** circle[r][i] = [vertexA, vertexB]: the circle method on vertices, round r */
  circle: [number, number][][];
  /** Week → [cycle, position in cycle] */
  weekCycle: [number, number][];
  cycles: number;
  cycleLength: number[];
  layouts: { cell: number; home: number; away: number }[][];
  /** Games that can't change (team indices) */
  locks: { week: number; cell: number; home: number; away: number }[];
  pinned: [number, number][] | null; // week 1 matchups (team indices, bye included)
  mirror: boolean;
  apart: [number, number][];
  dated: { team: number; kind: "bye" | "early" | "late"; week: number; weight: number }[];
  season: { team: number; kind: "early" | "late"; weight: number }[];
  rules: Rule[];
}

function circleRounds(v: number): [number, number][][] {
  const rounds: [number, number][][] = [];
  let ring = Array.from({ length: v - 1 }, (_, i) => i + 1);
  for (let r = 0; r < v - 1; r++) {
    const order = [0, ...ring];
    const pairs: [number, number][] = [];
    for (let i = 0; i < v / 2; i++) pairs.push([order[i], order[v - 1 - i]]);
    rounds.push(pairs);
    ring = [ring[ring.length - 1], ...ring.slice(0, -1)];
  }
  return rounds;
}

function prepare(input: SolverInput): Problem {
  const n = input.teams.length;
  if (n < 2) throw new Error("A schedule needs at least 2 teams.");
  if (new Set(input.teams).size !== n) throw new Error("Each team can only be listed once.");
  const idx = new Map(input.teams.map((t, i) => [t, i]));
  const team = (t: string) => {
    const i = idx.get(t);
    if (i === undefined) throw new Error(`"${t}" isn't one of the teams.`);
    return i;
  };
  const v = n % 2 ? n + 1 : n;
  const bye = n % 2 ? n : -1;
  const cells = input.slots * input.courts;
  if (input.slots < 1 || input.courts < 1) throw new Error("A night needs at least one time slot and one court.");
  // More teams than the courts and times hold: the extra teams sit out each week
  const games = Math.min(Math.floor(n / 2), cells);
  const partial = games < Math.floor(n / 2);
  if (partial && (input.firstWeek?.length || input.mirrorFinalWeek)) {
    throw new Error("Locked week 1 lineups and a mirrored final week don't work yet when teams sit out every week.");
  }
  if (input.weeks < 1) throw new Error("A season needs at least one week.");
  const rounds = v - 1;
  const cycles = Math.ceil(input.weeks / rounds);
  const weekCycle: [number, number][] = [];
  const cycleLength: number[] = [];
  for (let w = 0; w < input.weeks; w++) weekCycle.push([Math.floor(w / rounds), w % rounds]);
  for (let c = 0; c < cycles; c++) cycleLength.push(Math.min(rounds, input.weeks - c * rounds));

  const layouts = (input.firstWeek ?? []).map((lineup, li) => {
    if (lineup.length !== games) throw new Error(`Week 1 lineup ${li + 1} needs ${games} games.`);
    const seen = new Set<number>();
    const cellsUsed = new Set<number>();
    return lineup.map((g) => {
      if (g.slot < 0 || g.slot >= input.slots || g.court < 0 || g.court >= input.courts) {
        throw new Error(`Week 1 lineup ${li + 1} uses a time or court that isn't on the schedule.`);
      }
      const cell = g.slot * input.courts + g.court;
      const h = team(g.home);
      const a = team(g.away);
      if (h === a) throw new Error(`Week 1 lineup ${li + 1} has ${g.home} playing itself.`);
      if (seen.has(h) || seen.has(a)) throw new Error(`Week 1 lineup ${li + 1} has a team twice.`);
      if (cellsUsed.has(cell)) throw new Error(`Week 1 lineup ${li + 1} has two games on one court at the same time.`);
      seen.add(h);
      seen.add(a);
      cellsUsed.add(cell);
      return { cell, home: h, away: a };
    });
  });
  const key = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  let pinned: [number, number][] | null = null;
  if (layouts.length) {
    const pairs = layouts.map((l) =>
      l
        .map((g) => key(g.home, g.away))
        .sort()
        .join(","),
    );
    if (new Set(pairs).size > 1) throw new Error("Every week 1 lineup needs the same matchups.");
    pinned = layouts[0].map((g) => [g.home, g.away]);
    if (bye >= 0) {
      const playing = new Set(layouts[0].flatMap((g) => [g.home, g.away]));
      const out = [...Array(n).keys()].find((t) => !playing.has(t))!;
      pinned.push([out, bye]);
    }
  }
  const mirror = !!input.mirrorFinalWeek;
  if (mirror && cycles < 2) throw new Error("A final week that mirrors week 1 needs more than one round robin.");

  const taken = new Set<string>();
  const locks = (input.locked ?? []).map((g) => {
    const where = `The locked game in week ${g.week + 1}`;
    if (g.week < 0 || g.week >= input.weeks) throw new Error(`A locked game is outside the season.`);
    if (g.slot < 0 || g.slot >= input.slots || g.court < 0 || g.court >= input.courts)
      throw new Error(`${where} uses a time or court that isn't on the schedule.`);
    if (layouts.length && g.week === 0) throw new Error("Week 1 comes from its lineups, so its games can't be locked one by one.");
    if (mirror && g.week === input.weeks - 1 && g.week > 0)
      throw new Error("The final week mirrors week 1: lock the game in week 1 instead.");
    const h = team(g.home);
    const a = team(g.away);
    if (h === a) throw new Error(`${where} has ${g.home} playing itself.`);
    const cell = g.slot * input.courts + g.court;
    for (const k of [`t${h}`, `t${a}`, `c${cell}`].map((x) => `${g.week}:${x}`)) {
      if (taken.has(k)) throw new Error(`Two locked games in week ${g.week + 1} share a team, or a court at the same time.`);
      taken.add(k);
    }
    return { week: g.week, cell, home: h, away: a };
  });

  const dated: Problem["dated"] = [];
  const season: Problem["season"] = [];
  const reqs = input.requests ?? [];
  // Lexicographic by priority: one unmet request outweighs every request ranked below it. Season-long requests count
  // once per game, so they can miss up to a season's worth.
  const weightsBy = (group: TeamRequest[], units: number) => {
    const weightOf = new Map<number, number>();
    let below = 0;
    for (const pr of [...new Set(group.map((r) => r.priority ?? 1))].sort((a, b) => b - a)) {
      const w = below + 1;
      weightOf.set(pr, w);
      below += w * units * group.filter((r) => (r.priority ?? 1) === pr).length;
    }
    return weightOf;
  };
  const datedWeight = weightsBy(
    reqs.filter((r) => r.week !== undefined),
    1,
  );
  const seasonWeight = weightsBy(
    reqs.filter((r) => r.week === undefined),
    input.weeks,
  );
  for (const r of reqs) {
    const t = team(r.team);
    if (r.week === undefined) {
      if (r.kind === "bye") throw new Error("A bye request needs a week.");
      season.push({ team: t, kind: r.kind, weight: seasonWeight.get(r.priority ?? 1)! });
    } else {
      if (r.week < 0 || r.week >= input.weeks) throw new Error(`A request for ${r.team} is outside the season.`);
      if (r.kind === "bye" && n % 2 === 0 && !partial) throw new Error(`Nobody sits out in this league, so ${r.team} can't have a bye.`);
      dated.push({ team: t, kind: r.kind, week: r.week, weight: datedWeight.get(r.priority ?? 1)! });
    }
  }

  return {
    n,
    v,
    bye,
    weeks: input.weeks,
    slots: input.slots,
    courts: input.courts,
    cells,
    games,
    partial,
    rounds,
    circle: circleRounds(v),
    weekCycle,
    cycles,
    cycleLength,
    layouts,
    locks,
    pinned,
    mirror,
    apart: (input.keepApart ?? []).map(([a, b]) => {
      if (a === b) throw new Error(`${a} can't be kept apart from itself.`);
      return [team(a), team(b)];
    }),
    dated,
    season,
    rules: input.rules ?? [...RULES],
  };
}

// ---------------------------------------------------------------------------
// A candidate schedule
//
// Rows are rounds: cycle c, position i is row c * rounds + i, and row w is week w. A short last cycle keeps its
// unplayed rounds as extra rows, so matchups can still move in and out of the weeks that are played.
// ---------------------------------------------------------------------------
interface State {
  /** per row: vertex → its opponent that week (the bye vertex for the team sitting out) */
  partner: Int16Array[];
  /** per row: vertex → the cell (slot * courts + court) of its game; -1 on a bye */
  cell: Int16Array[];
  /** per row: vertex → 1 if home */
  home: Uint8Array[];
  layout: number;
}

function clone(s: State): State {
  return {
    partner: s.partner.map((x) => x.slice()),
    cell: s.cell.map((x) => x.slice()),
    home: s.home.map((x) => x.slice()),
    layout: s.layout,
  };
}

function shuffle<T>(a: T[] | Int16Array, r: ReturnType<typeof rng>) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
}

const rowsOf = (p: Problem) => p.cycles * p.rounds;
const lastWeek = (p: Problem) => p.weeks - 1;

/** Rows the solver may not change: week 1 when its matchups are locked, and the mirrored final week. */
const pinnedRow = (p: Problem, row: number) => (row === 0 && (!!p.pinned || p.mirror)) || (p.mirror && row === lastWeek(p));
/** Week 1 with a locked lineup, and the mirrored final week: places come from the lineup or week 1. */
const placedRow = (p: Problem, row: number) => (row === 0 && p.layouts.length > 0) || (p.mirror && row === lastWeek(p));

/** A circle-method round robin, relabeled at random so its first round is week 1's matchups (if locked). */
function randomCycle(p: Problem, r: ReturnType<typeof rng>, first: [number, number][] | null): Int16Array[] {
  const label = new Int16Array(p.v);
  if (first) {
    const pairs = first.map((x) => [...x] as [number, number]);
    shuffle(pairs, r);
    p.circle[0].forEach(([a, b], i) => {
      const [x, y] = r.next() < 0.5 ? pairs[i] : [pairs[i][1], pairs[i][0]];
      label[a] = x;
      label[b] = y;
    });
  } else {
    const all = Array.from({ length: p.v }, (_, i) => i);
    shuffle(all, r);
    all.forEach((t, i) => (label[i] = t));
  }
  return p.circle.map((round) => {
    const partner = new Int16Array(p.v);
    for (const [a, b] of round) {
      partner[label[a]] = label[b];
      partner[label[b]] = label[a];
    }
    return partner;
  });
}

/** Gives a row's games distinct random cells and random home teams. */
function randomPlaces(p: Problem, s: State, row: number, r: ReturnType<typeof rng>) {
  const free = Array.from({ length: p.cells }, (_, i) => i);
  shuffle(free, r);
  let k = 0;
  const part = s.partner[row];
  for (let t = 0; t < p.n; t++) {
    const o = part[t];
    if (o === p.bye) {
      s.cell[row][t] = -1;
      continue;
    }
    if (t > o) continue;
    s.cell[row][t] = s.cell[row][o] = free[k++];
    const h = r.next() < 0.5 ? 1 : 0;
    s.home[row][t] = h;
    s.home[row][o] = 1 - h;
  }
}

/** Week 1's places from the chosen lineup. */
function placeLayout(p: Problem, s: State) {
  if (s.layout < 0) return;
  for (const g of p.layouts[s.layout]) {
    s.cell[0][g.home] = s.cell[0][g.away] = g.cell;
    s.home[0][g.home] = 1;
    s.home[0][g.away] = 0;
  }
}

function randomState(p: Problem, r: ReturnType<typeof rng>): State {
  const rows = rowsOf(p);
  const s: State = {
    partner: [],
    cell: Array.from({ length: rows }, () => new Int16Array(p.v).fill(-1)),
    home: Array.from({ length: rows }, () => new Uint8Array(p.v)),
    layout: p.layouts.length ? r.int(p.layouts.length) : -1,
  };
  let week1: [number, number][] | null = p.pinned;
  for (let c = 0; c < p.cycles; c++) {
    const pinFirst = c === 0 && (!!p.pinned || p.mirror);
    const pinLast = c === p.cycles - 1 && p.mirror;
    const cycle = randomCycle(p, r, pinFirst || pinLast ? week1 : null);
    // Round 0 holds week 1's matchups when pinned; shuffle the rest, then put round 0 where it belongs
    const order = Array.from({ length: p.rounds }, (_, i) => i);
    shuffle(order, r);
    const put = (pos: number) => {
      const at = order.indexOf(0);
      order[at] = order[pos];
      order[pos] = 0;
    };
    if (pinFirst) put(0);
    if (pinLast) put(p.cycleLength[c] - 1);
    order.forEach((round) => s.partner.push(cycle[round]));
    if (c === 0 && !week1) {
      // Week 1's matchups, for a mirrored final week without a locked lineup
      week1 = [];
      for (let t = 0; t < p.v; t++) if (t < s.partner[0][t]) week1.push([t, s.partner[0][t]]);
    }
  }
  for (let row = 0; row < rows; row++) randomPlaces(p, s, row, r);
  placeLayout(p, s);
  return s;
}

// ---------------------------------------------------------------------------
// Laying out a state as games, and scoring it
// ---------------------------------------------------------------------------
/** @internal shared with full-nights.ts */
export interface Laid {
  slot: Int16Array; // [week * n + team] → slot, -1 on a bye
  court: Int16Array;
  home: Int8Array; // 1 home, 0 away, -1 bye
  opp: Int16Array;
}

function lay(p: Problem, s: State, out?: Laid): Laid {
  const size = p.weeks * p.n;
  const L = out ?? { slot: new Int16Array(size), court: new Int16Array(size), home: new Int8Array(size), opp: new Int16Array(size) };
  const last = lastWeek(p);
  for (let w = 0; w < p.weeks; w++) {
    const mirrored = p.mirror && w === last && w > 0;
    const src = mirrored ? 0 : w;
    const part = s.partner[src];
    const cell = s.cell[src];
    const home = s.home[src];
    for (let t = 0; t < p.n; t++) {
      const i = w * p.n + t;
      const o = part[t];
      if (o === p.bye) {
        L.slot[i] = L.court[i] = L.home[i] = L.opp[i] = -1;
        continue;
      }
      let sl = Math.floor(cell[t] / p.courts);
      let co = cell[t] % p.courts;
      let h = home[t];
      if (mirrored) {
        sl = p.slots - 1 - sl;
        co = p.courts - 1 - co;
        h = 1 - h;
      }
      L.slot[i] = sl;
      L.court[i] = co;
      L.home[i] = h;
      L.opp[i] = o;
    }
  }
  return L;
}

/** Spread over k buckets: games past the even share (the ceiling of games / k) in any bucket. */
function excess(counts: number[], played: number, k: number): number {
  const cap = Math.ceil(played / k);
  let e = 0;
  for (const c of counts) if (c > cap) e += c - cap;
  return e;
}

/** Same value in back-to-back played weeks (b2b), and three in a row (streaks). */
function runs(p: Problem, arr: Int16Array | Int8Array, t: number): [number, number] {
  let prev2 = -2;
  let prev = -2;
  let b2b = 0;
  let streaks = 0;
  for (let w = 0; w < p.weeks; w++) {
    const x = arr[w * p.n + t];
    if (x < 0) continue; // a bye doesn't break or extend a run
    if (x === prev) {
      b2b++;
      if (x === prev2) streaks++;
    }
    prev2 = prev;
    prev = x;
  }
  return [b2b, streaks];
}

function score(p: Problem, L: Laid): Record<Rule, number> {
  const sc: Record<Rule, number> = {
    no_rematch_b2b: 0,
    bye_balance: 0,
    bye_b2b: 0,
    bye_requests: 0,
    bye_halves: 0,
    bye_spacing: 0,
    time_split: 0,
    court_split: 0,
    keep_apart: 0,
    time_streaks: 0,
    time_b2b: 0,
    court_streaks: 0,
    court_b2b: 0,
    home_away: 0,
    dated_requests: 0,
    season_requests: 0,
  };
  const n = p.n;
  const slotCount = new Array(p.slots);
  const courtCount = new Array(p.courts);
  for (let t = 0; t < n; t++) {
    slotCount.fill(0);
    courtCount.fill(0);
    let played = 0;
    let home = 0;
    for (let w = 0; w < p.weeks; w++) {
      const i = w * n + t;
      if (L.slot[i] < 0) continue;
      played++;
      slotCount[L.slot[i]]++;
      courtCount[L.court[i]]++;
      home += L.home[i];
      if (w > 0 && L.opp[i] >= 0 && L.opp[i] === L.opp[i - n] && t < L.opp[i]) sc.no_rematch_b2b++;
    }
    sc.time_split += excess(slotCount, played, p.slots);
    sc.court_split += excess(courtCount, played, p.courts);
    sc.home_away += excess([home, played - home], played, 2);
    const [tb, ts] = runs(p, L.slot, t);
    const [cb, cs] = runs(p, L.court, t);
    sc.time_b2b += tb;
    sc.time_streaks += ts;
    sc.court_b2b += cb;
    sc.court_streaks += cs;
  }
  for (const [a, b] of p.apart) {
    for (let w = 0; w < p.weeks; w++) {
      const sa = L.slot[w * n + a];
      if (sa >= 0 && sa === L.slot[w * n + b] && L.opp[w * n + a] !== b) sc.keep_apart++;
    }
  }
  const lastSlot = p.slots - 1;
  for (const r of p.dated) {
    const sl = L.slot[r.week * n + r.team];
    if (r.kind === "bye") {
      if (sl >= 0) sc.bye_requests += r.weight;
    } else if (sl < 0 || (r.kind === "early" ? sl !== 0 : sl !== lastSlot)) sc.dated_requests += r.weight;
  }
  for (const r of p.season) {
    for (let w = 0; w < p.weeks; w++) {
      const sl = L.slot[w * n + r.team];
      if (sl >= 0 && (r.kind === "early" ? sl !== 0 : sl !== lastSlot)) sc.season_requests += r.weight;
    }
  }
  if (p.bye >= 0 || p.partial) {
    const byes: number[][] = Array.from({ length: n }, () => []);
    for (let w = 0; w < p.weeks; w++) for (let t = 0; t < n; t++) if (L.slot[w * n + t] < 0) byes[t].push(w);
    Object.assign(sc, byeCounts(p.weeks, byes));
  }
  return sc;
}

// ---------------------------------------------------------------------------
// Moves. Each changes the state and returns how to undo it.
// ---------------------------------------------------------------------------
type Undo = () => void;

function snapshot(s: State, rows: number[]): Undo {
  const saved = rows.map((row) => [row, s.partner[row].slice(), s.cell[row].slice(), s.home[row].slice()] as const);
  return () => {
    for (const [row, part, cell, home] of saved) {
      s.partner[row] = part;
      s.cell[row] = cell;
      s.home[row] = home;
    }
  };
}

/**
 * Swaps an alternating chain of games between two rounds of the same cycle (a Kempe chain): both stay full rounds,
 * and between them they hold the same games, so the round robin still holds. Any round robin can be reached this way.
 */
function kempe(p: Problem, s: State, a: number, b: number, start: number, r: ReturnType<typeof rng>) {
  const pa = s.partner[a];
  const pb = s.partner[b];
  const chain: number[] = [];
  let x = start;
  do {
    chain.push(x);
    const y = pa[x];
    chain.push(y);
    x = pb[y];
  } while (x !== start);
  for (const t of chain) {
    const tmp = pa[t];
    pa[t] = pb[t];
    pb[t] = tmp;
  }
  // The chain's old games free their cells; its new games take them, with new home teams
  for (const row of [a, b]) {
    const part = s.partner[row];
    const cells = new Set<number>();
    for (const t of chain) if (t !== p.bye && part[t] !== p.bye) cells.add(s.cell[row][t]);
    const free = [...cells].filter((c) => c >= 0);
    shuffle(free, r);
    let k = 0;
    for (const t of chain) {
      const o = part[t];
      if (t === p.bye) continue;
      if (o === p.bye) {
        s.cell[row][t] = -1;
        continue;
      }
      if (t > o) continue;
      s.cell[row][t] = s.cell[row][o] = free[k++];
      const h = r.next() < 0.5 ? 1 : 0;
      s.home[row][t] = h;
      s.home[row][o] = 1 - h;
    }
  }
}

function move(p: Problem, s: State, r: ReturnType<typeof rng>): Undo | null {
  const roll = r.next();
  if (roll < 0.5) {
    // Swap the places of two games in a week, or move one to a free court and time
    const w = r.int(p.weeks);
    if (placedRow(p, w)) return null;
    const t = r.int(p.n);
    const o = s.partner[w][t];
    if (o === p.bye) return null;
    const target = r.int(p.cells);
    const from = s.cell[w][t];
    if (target === from) return null;
    const undo = snapshot(s, [w]);
    for (let u = 0; u < p.n; u++) if (s.cell[w][u] === target) s.cell[w][u] = from;
    s.cell[w][t] = s.cell[w][o] = target;
    return undo;
  }
  if (roll < 0.62) {
    const w = r.int(p.weeks);
    if (placedRow(p, w)) return null;
    const t = r.int(p.n);
    const o = s.partner[w][t];
    if (o === p.bye) return null;
    s.home[w][t] ^= 1;
    s.home[w][o] ^= 1;
    return () => {
      s.home[w][t] ^= 1;
      s.home[w][o] ^= 1;
    };
  }
  if (roll < 0.9) {
    // Kempe chain between two rounds of one cycle
    const c = r.int(p.cycles);
    const a = c * p.rounds + r.int(p.rounds);
    const b = c * p.rounds + r.int(p.rounds);
    if (a === b || pinnedRow(p, a) || pinnedRow(p, b)) return null;
    const undo = snapshot(s, [a, b]);
    kempe(p, s, a, b, r.int(p.v), r);
    return undo;
  }
  if (roll < 0.97) {
    // Swap two whole weeks (matchups and places) within a cycle
    const c = r.int(p.cycles);
    const a = c * p.rounds + r.int(p.rounds);
    const b = c * p.rounds + r.int(p.rounds);
    if (a === b || pinnedRow(p, a) || pinnedRow(p, b)) return null;
    const swap = () => {
      [s.partner[a], s.partner[b]] = [s.partner[b], s.partner[a]];
      [s.cell[a], s.cell[b]] = [s.cell[b], s.cell[a]];
      [s.home[a], s.home[b]] = [s.home[b], s.home[a]];
    };
    swap();
    return swap;
  }
  if (p.layouts.length > 1) {
    const before = s.layout;
    const undo = snapshot(s, [0]);
    s.layout = (s.layout + 1 + r.int(p.layouts.length - 1)) % p.layouts.length;
    placeLayout(p, s);
    return () => {
      undo();
      s.layout = before;
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// The search
// ---------------------------------------------------------------------------
const vector = (p: Problem, sc: Record<Rule, number>) => p.rules.map((k) => sc[k]);

/** Locked games not where they were locked. */
function lockMisses(p: Problem, L: Laid): number {
  let miss = 0;
  for (const g of p.locks) {
    const i = g.week * p.n + g.home;
    if (L.opp[i] !== g.away || L.home[i] !== 1 || L.slot[i] * p.courts + L.court[i] !== g.cell) miss++;
  }
  return miss;
}

function solveOnce(
  p: Problem,
  r: Rng,
  movesPerRule: number,
  judge: (L: Laid) => number[],
  start?: State,
): { state: State; scores: number[] } {
  const L = lay(p, randomState(p, r));
  return annealByRule({
    start: start ?? randomState(p, r),
    clone,
    score: (s) => judge(lay(p, s, L)),
    move: (s) => move(p, s, r),
    rng: r,
    movesPerRule,
  });
}

/** Weeks re-solved at a time when improving a full-nights schedule, and how many times. */
const WINDOW = 6;
const WINDOWS = 8;

export function solveSeason(input: SolverInput): SolverResult {
  const p = prepare(input);
  const r = rng(input.seed ?? 1);
  const movesPerRule = input.movesPerRule ?? EFFORT_MOVES[input.effort ?? "max"];
  // Locked games first: a schedule that moves one loses to any that doesn't
  const judge = (L: Laid) => [lockMisses(p, L), ...vector(p, score(p, L))];
  // The best schedule so far, by rule order
  let best: { L: Laid; v: number[]; layout: number } | null = null;
  const keep = (L: Laid, layout: number) => {
    const v = judge(L);
    if (!best || lexLess(v, best.v)) best = { L, v, layout };
  };
  const full = p.bye < 0 && p.games === p.cells;
  const current = input.current ? laidFrom(p, input.teams, input.current) : null;
  if (current && lockMisses(p, current))
    throw new Error("A locked game isn't where the schedule to improve has it. Move it there first, or start over.");
  if (current) {
    keep(current, layoutOf(p, current));
    if (full) {
      // Re-solve a few weeks at a time with the rest of the schedule locked, keeping only what's better
      for (let k = 0; k < WINDOWS; k++) {
        const b = best!;
        const open = windowOf(p, r);
        const locks = [...p.locks];
        for (let w = 0; w < p.weeks; w++) {
          if (open.has(w) || (w === 0 && p.layouts.length) || (p.mirror && w === lastWeek(p) && w > 0)) continue;
          for (let t = 0; t < p.n; t++) {
            const i = w * p.n + t;
            if (b.L.home[i] !== 1) continue;
            // The admin's own locks are in already (and the schedule keeps them)
            if (!p.locks.some((g) => g.week === w && g.home === t))
              locks.push({ week: w, cell: b.L.slot[i] * p.courts + b.L.court[i], home: t, away: b.L.opp[i] });
          }
        }
        const layouts = open.has(0) || b.layout < 0 ? p.layouts : [p.layouts[b.layout]];
        const L = solveFullNights({ ...p, locks, layouts }, r, Math.round((movesPerRule * 4) / WINDOWS), judge, b.L);
        if (L) keep(L, layoutOf(p, L));
      }
      // Then the courts over the whole season, for the times and matchups found
      const b = best!;
      keep(recourt(p, r, b.layout, b.L, movesPerRule), b.layout);
    }
    // The general search, from the schedule as it is (shortcut: leagues where teams sit out every week only get a
    // fresh search, kept if better; give them their own start state if that proves too weak)
    const b = best!;
    const start = p.partial ? null : stateFrom(p, b.L, b.layout, r);
    if (start) keep(lay(p, solveOnce(p, r, movesPerRule, judge, start).state), start.layout);
    else if (p.partial) {
      const run = solvePartialNights(p, r, movesPerRule, judge);
      if (run) keep(run.L, -1);
    }
  } else {
    for (let i = 0; i < Math.max(1, input.restarts ?? 1); i++) {
      if (p.partial) {
        const run = solvePartialNights(p, r, movesPerRule, judge);
        if (run) keep(run.L, -1);
        continue;
      }
      // Full nights (every court at every time, nobody sitting out) also get a search of their own; keep the better
      if (full) {
        const L = solveFullNights(p, r, movesPerRule * 4, judge);
        if (L) keep(L, layoutOf(p, L));
      }
      const run = solveOnce(p, r, movesPerRule, judge);
      keep(lay(p, run.state), run.state.layout);
    }
  }
  if (!best) throw new Error("Couldn't fit the games without a team playing twice in a week. Try more weeks, or more courts or times.");
  const { L, v, layout } = best as { L: Laid; v: number[]; layout: number };
  if (v[0] > 0) throw new Error("Couldn't keep every locked game in a round robin. Unlock some and try again.");
  const games: SolvedGame[] = [];
  const byes: SolverResult["byes"] = [];
  for (let w = 0; w < p.weeks; w++) {
    for (let t = 0; t < p.n; t++) {
      const i = w * p.n + t;
      if (L.slot[i] < 0) byes.push({ week: w, team: input.teams[t] });
      else if (L.home[i] === 1)
        games.push({ week: w, slot: L.slot[i], court: L.court[i], home: input.teams[t], away: input.teams[L.opp[i]] });
    }
  }
  games.sort((a, b) => a.week - b.week || a.slot - b.slot || a.court - b.court);
  return {
    games,
    byes,
    scores: p.rules.map((rule, i) => ({ rule, value: v[i + 1] })),
    firstWeekLayout: layout >= 0 ? layout : null,
  };
}

/** Weeks to re-solve: a run of weeks in a row, or (half the time) weeks anywhere; never the mirrored final week. */
function windowOf(p: Problem, r: Rng): Set<number> {
  const weeks = [...Array(p.weeks).keys()].filter((w) => !(p.mirror && w === lastWeek(p) && w > 0));
  const k = Math.min(WINDOW, weeks.length);
  if (r.next() < 0.5) {
    const from = r.int(weeks.length - k + 1);
    return new Set(weeks.slice(from, from + k));
  }
  shuffle(weeks, r);
  return new Set(weeks.slice(0, k));
}

/** A schedule to improve, laid out; checked for the rules the solver never breaks. */
function laidFrom(p: Problem, teams: string[], games: SolvedGame[]): Laid {
  const size = p.weeks * p.n;
  const L: Laid = {
    slot: new Int16Array(size).fill(-1),
    court: new Int16Array(size).fill(-1),
    home: new Int8Array(size).fill(-1),
    opp: new Int16Array(size).fill(-1),
  };
  const idx = new Map(teams.map((t, i) => [t, i]));
  const bad = (why: string) => new Error(`The schedule to improve ${why}.`);
  const perWeek = new Array<number>(p.weeks).fill(0);
  const cells = new Set<number>();
  for (const g of games) {
    const h = idx.get(g.home);
    const a = idx.get(g.away);
    if (h === undefined || a === undefined) throw bad("has a team that isn't in the league");
    if (g.week < 0 || g.week >= p.weeks || g.slot < 0 || g.slot >= p.slots || g.court < 0 || g.court >= p.courts || h === a)
      throw bad("has a game outside the weeks, times or courts");
    const cell = g.week * p.cells + g.slot * p.courts + g.court;
    if (cells.has(cell) || L.opp[g.week * p.n + h] >= 0 || L.opp[g.week * p.n + a] >= 0)
      throw bad(`has a team or a court twice in week ${g.week + 1}`);
    cells.add(cell);
    perWeek[g.week]++;
    for (const [t, o, home] of [
      [h, a, 1],
      [a, h, 0],
    ]) {
      const i = g.week * p.n + t;
      L.slot[i] = g.slot;
      L.court[i] = g.court;
      L.home[i] = home;
      L.opp[i] = o;
    }
  }
  if (perWeek.some((x) => x !== p.games)) throw bad(`needs ${p.games} games every week`);
  // Strict round robin: a pair (or a team and its bye) meets a k-th time only once every pair has met k - 1 times
  const met = new Int16Array(p.v * p.v);
  const pairs = (p.v * (p.v - 1)) / 2;
  const level = new Int32Array(Math.ceil((p.weeks * p.v) / 2 / pairs) + 2);
  level[0] = pairs;
  let floor = 0;
  for (let w = 0; w < p.weeks; w++) {
    const games: [number, number][] = [];
    for (let t = 0; t < p.n; t++) {
      const o = L.opp[w * p.n + t];
      if (o < 0) {
        if (p.bye < 0 && !p.partial) throw bad(`has ${teams[t]} sitting out in week ${w + 1}`);
        if (p.bye >= 0 && !p.partial) games.push([t, p.bye]);
      } else if (t < o) games.push([t, o]);
    }
    for (const [a, b] of games) {
      const k = met[a * p.v + b]++;
      met[b * p.v + a]++;
      if (k > floor) throw bad(`repeats a game in week ${w + 1} before every team has played every other`);
      level[k]--;
      level[k + 1]++;
      while (level[floor] === 0) floor++;
    }
  }
  if (p.mirror && p.weeks > 1) {
    const last = lastWeek(p);
    for (let t = 0; t < p.n; t++) {
      const i = t;
      const j = last * p.n + t;
      // A team sitting out week 1 sits out the final week too
      if (L.opp[i] < 0) {
        if (L.opp[j] >= 0) throw bad("has a final week that doesn't mirror week 1");
        continue;
      }
      if (
        L.opp[j] !== L.opp[i] ||
        L.slot[j] !== p.slots - 1 - L.slot[i] ||
        L.court[j] !== p.courts - 1 - L.court[i] ||
        L.home[j] !== 1 - L.home[i]
      )
        throw bad("has a final week that doesn't mirror week 1");
    }
  }
  if (p.layouts.length && layoutOf(p, L) < 0) throw bad("doesn't start with one of the week 1 lineups");
  return L;
}

/** The general search's state for a laid-out schedule; null if a short last cycle's unplayed rounds can't be filled in. */
function stateFrom(p: Problem, L: Laid, layout: number, r: Rng): State | null {
  const rows = rowsOf(p);
  const s: State = {
    partner: [],
    cell: Array.from({ length: rows }, () => new Int16Array(p.v).fill(-1)),
    home: Array.from({ length: rows }, () => new Uint8Array(p.v)),
    layout,
  };
  for (let w = 0; w < p.weeks; w++) {
    const part = new Int16Array(p.v);
    for (let t = 0; t < p.n; t++) {
      const i = w * p.n + t;
      if (L.opp[i] < 0) {
        // The one team sitting out (laidFrom checked every week has all its games)
        part[t] = p.bye;
        part[p.bye] = t;
        continue;
      }
      part[t] = L.opp[i];
      s.cell[w][t] = L.slot[i] * p.courts + L.court[i];
      s.home[w][t] = L.home[i];
    }
    s.partner.push(part);
  }
  if (rows === p.weeks) return s;
  // The last cycle's unplayed rounds: the pairs it hasn't played yet, split into rounds by backtracking
  const left = new Uint8Array(p.v * p.v);
  for (let a = 0; a < p.v; a++) for (let b = 0; b < p.v; b++) left[a * p.v + b] = a === b ? 0 : 1;
  for (let w = (p.cycles - 1) * p.rounds; w < p.weeks; w++) for (let t = 0; t < p.v; t++) left[t * p.v + s.partner[w][t]] = 0;
  let nodes = 0;
  const round = (row: number): boolean => {
    if (row === rows) return true;
    const part = new Int16Array(p.v).fill(-1);
    const pick = (): boolean => {
      if (++nodes > 200_000) return false;
      const a = part.indexOf(-1);
      if (a < 0) {
        s.partner[row] = part.slice();
        return round(row + 1);
      }
      for (let b = a + 1; b < p.v; b++) {
        if (part[b] >= 0 || !left[a * p.v + b]) continue;
        part[a] = b;
        part[b] = a;
        left[a * p.v + b] = left[b * p.v + a] = 0;
        if (pick()) return true;
        left[a * p.v + b] = left[b * p.v + a] = 1;
        part[a] = part[b] = -1;
      }
      return false;
    };
    return pick();
  };
  if (!round(p.weeks)) return null;
  for (let row = p.weeks; row < rows; row++) randomPlaces(p, s, row, r);
  return s;
}

/** Which locked week 1 lineup a laid-out schedule uses. */
function layoutOf(p: Problem, L: Laid): number {
  return p.layouts.findIndex((lineup) =>
    lineup.every((g) => {
      const i = g.home;
      return L.opp[i] === g.away && L.home[i] === 1 && L.slot[i] * p.courts + L.court[i] === g.cell;
    }),
  );
}

// ---------------------------------------------------------------------------
// Report: the verify script's checks, for the admin page and tests
// ---------------------------------------------------------------------------
export interface TeamReport {
  team: string;
  played: number;
  /** Games in each time slot and on each court */
  slots: number[];
  courts: number[];
  home: number;
  timeB2b: number;
  timeLongest: number;
  courtB2b: number;
  courtLongest: number;
  /** "ELLE…" for two slots (E early, L late), slot numbers otherwise; "-" for a bye */
  timePattern: string;
  courtPattern: string;
}

export function scheduleReport(teams: string[], weeks: number, slots: number, courts: number, games: SolvedGame[]): TeamReport[] {
  return teams.map((team) => {
    const seq = Array.from({ length: weeks }, (_, w) => games.find((g) => g.week === w && (g.home === team || g.away === team)) ?? null);
    const played = seq.filter(Boolean) as SolvedGame[];
    const longest = (xs: number[]) => {
      let best = xs.length ? 1 : 0;
      let cur = 1;
      for (let i = 1; i < xs.length; i++) {
        cur = xs[i] === xs[i - 1] ? cur + 1 : 1;
        best = Math.max(best, cur);
      }
      return best;
    };
    const b2b = (xs: number[]) => xs.reduce((n, x, i) => n + (i > 0 && x === xs[i - 1] ? 1 : 0), 0);
    const ts = played.map((g) => g.slot);
    const cs = played.map((g) => g.court);
    return {
      team,
      played: played.length,
      slots: Array.from({ length: slots }, (_, s) => ts.filter((x) => x === s).length),
      courts: Array.from({ length: courts }, (_, c) => cs.filter((x) => x === c).length),
      home: played.filter((g) => g.home === team).length,
      timeB2b: b2b(ts),
      timeLongest: longest(ts),
      courtB2b: b2b(cs),
      courtLongest: longest(cs),
      timePattern: seq.map((g) => (!g ? "-" : slots === 2 ? (g.slot === 0 ? "E" : "L") : String(g.slot + 1))).join(""),
      courtPattern: seq.map((g) => (g ? String(g.court + 1) : "-")).join(""),
    };
  });
}
