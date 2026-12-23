/**
 * The schedule generator for full nights: an even number of teams that fill every court in every time slot (BVLA:
 * 8 teams, 2 times × 2 courts). Called by season-solver.ts, which falls back to its general search otherwise.
 *
 * On a full night the two teams in a game share a time, so the time rules (splits, streaks, back-to-backs, kept-apart
 * teams, early/late requests) depend only on which teams play at which time each week: the time pattern. So it works
 * in three steps, the way the rules are ranked:
 *
 * 1. Time pattern: search each team's week-by-week times directly. The main move swaps two teams' times in two weeks
 *    at once, which keeps every team's split and every time slot's size exactly as they were. Then a walk over
 *    patterns exactly as good, since the courts suit some better than others.
 * 2. Matchups: fit a round robin to the pattern (teams only play others at the same time that week), by backtracking,
 *    preferring games between kept-apart teams in the weeks they share a time, and no rematch within `gap` weeks.
 * 3. Courts and home/away: courts exactly (a week's courts are one order of the games at each time, so a search over
 *    the weeks with a lower bound finds the best), then a small search over who's home.
 *
 * Several time searches per locked week 1 lineup, most of them on the lineup doing best; the best schedule by rule
 * order wins.
 *
 * Pure and seeded, like the rest of the solver.
 */
import { lexLess } from "./anneal";
import type { Laid, Problem, Rng, Rule } from "./season-solver";

type Pair = [number, number];

interface Plan {
  /** Time patterns, equally good on the time rules; pattern[w * n + t] = time slot */
  patterns: Int8Array[];
  /** per week: the fixed games (week 1 and its mirror), as team pairs */
  games: Pair[][];
}

/** Every perfect matching of a group's members (3 for 4 teams, 15 for 6, 105 for 8). */
function matchingsOf(members: number[]): Pair[][] {
  if (members.length === 0) return [[]];
  const [a, ...rest] = members;
  const out: Pair[][] = [];
  rest.forEach((b, i) => {
    const others = rest.filter((_, j) => j !== i);
    for (const m of matchingsOf(others)) out.push([[a, b], ...m]);
  });
  return out;
}

/** Locked games' places, by week and pair (see placeKey). */
function lockedPlaces(p: Problem): Map<number, { cell: number; home: number }> {
  return new Map(p.locks.map((g) => [placeKey(p.n, g.week, g.home, g.away), { cell: g.cell, home: g.home }]));
}
const placeKey = (n: number, w: number, a: number, b: number) => (w * n + Math.min(a, b)) * n + Math.max(a, b);

/** Matchings of every even group size up to `size` (positions in the group). */
function matchingsUpTo(size: number): Pair[][][] {
  return Array.from({ length: size + 1 }, (_, k) => (k % 2 ? [] : matchingsOf(Array.from({ length: k }, (_, i) => i))));
}

/** Weights from the league's rule order: each rule counts `base` times the one below it (lexicographic when `base` is
 * more than a rule can ever count). */
function weightsFor(p: Problem, rules: Rule[], base: number): Map<Rule, number> {
  const ranked = p.rules.filter((r) => rules.includes(r));
  return new Map(ranked.map((r, i) => [r, Math.pow(base, ranked.length - 1 - i)]));
}

/** Patterns kept from the time search's best plateau, the moves taken between two, and the walk's share of moves. */
const PATTERNS = 80;
const MOVES_PER_PATTERN = 1500;
const PATTERN_STEP = 5;
const WALK = 0.5;
/** Search settings, tuned on BVLA's Spring 2027 setup. */
const fullTuning = { hot: 3, cold: 0.1, courtBase: 4, courtHot: 3 };

/**
 * `start`: a schedule to start the time search from (its times must fit the locked games). Rematches keep their full
 * distance when the league ranks that first (of the rules that matter in the season); where no schedule can (locked games, say), they may come closer.
 */
export function solveFullNights(p: Problem, r: Rng, effort: number, judge: (L: Laid) => number[], start?: Laid): Laid | null {
  let gap = p.rules[0] === "no_rematch_b2b" ? p.gap : 2;
  for (const x of p.locks)
    for (const y of p.locks)
      if (x.week < y.week && placeKey(p.n, 0, x.home, x.away) === placeKey(p.n, 0, y.home, y.away)) gap = Math.min(gap, y.week - x.week);
  for (gap = Math.max(2, gap); gap >= 2; gap--) {
    const L = solveWithGap({ ...p, gap }, r, effort, judge, start);
    if (L) return L;
  }
  return null;
}

function solveWithGap(p: Problem, r: Rng, effort: number, judge: (L: Laid) => number[], start?: Laid): Laid | null {
  const lex = lexLess;
  let best: { L: Laid; v: number[]; layout: number } | null = null;
  const layouts = p.layouts.length ? p.layouts.map((_, i) => i) : [-1];
  // The same moves in all as three searches of `effort` each, shared out over the lineups; at lower effort, fewer
  // searches, since a short one can't even meet the top time rules
  const attempts = Math.max(1, Math.min(ATTEMPTS, Math.round(effort / ATTEMPT_MOVES)));
  const share = Math.round((effort * 3) / attempts / layouts.length);
  // One attempt per locked week 1 lineup, then the rest on the lineup doing best (some can't avoid a team conflict)
  for (let attempt = 0; attempt < attempts * layouts.length; attempt++) {
    let layout = layouts[attempt % layouts.length];
    if (attempt >= layouts.length && best) layout = best.layout;
    const plan = timePattern(p, r, layout, share, start);
    if (!plan) continue;
    // Patterns equally good on the time rules can differ a lot on courts, and so can the few round robins each
    // holds: try them all with exact courts, then search home/away on the best. Where courts can't be solved exactly
    // (more courts), each gets a short court search, together no more than 12 round robins had before
    const candidates = plan.patterns.flatMap((pattern) =>
      matchups(p, pattern, plan.games, ROUND_ROBINS).map((games) => ({ pattern, games })),
    );
    const screen = Math.round((share * 12) / 8 / Math.max(1, candidates.length));
    let pick: { L: Laid; v: number[]; pattern: Int8Array; games: Pair[][] } | null = null;
    for (const { pattern, games } of candidates) {
      const L = courtsAndHome(p, r, layout, pattern, games, screen, true);
      const v = judge(L);
      if (!pick || lex(v, pick.v)) pick = { L, v, pattern, games };
    }
    if (!pick) continue;
    const L = courtsAndHome(p, r, layout, pick.pattern, pick.games, Math.round(share / 8));
    for (const cand of [pick.L, L]) {
      const v = judge(cand);
      if (!best || lex(v, best.v)) best = { L: cand, v, layout };
    }
  }
  return best?.L ?? null;
}

/** The courts and home teams again, for a schedule's times and matchups as they are. */
export function recourt(p: Problem, r: Rng, layout: number, L: Laid, moves: number): Laid {
  const { n, weeks: W } = p;
  const pattern = new Int8Array(W * n);
  const games: Pair[][] = [];
  for (let w = 0; w < W; w++) {
    games.push([]);
    for (let t = 0; t < n; t++) {
      pattern[w * n + t] = L.slot[w * n + t];
      if (t < L.opp[w * n + t]) games[w].push([t, L.opp[w * n + t]]);
    }
  }
  return courtsAndHome(p, r, layout, pattern, games, moves);
}

// ---------------------------------------------------------------------------
// 1. Time pattern
// ---------------------------------------------------------------------------
function timePattern(p: Problem, r: Rng, layout: number, moves: number, start?: Laid): Plan | null {
  const { n, weeks: W, slots: S, courts: C } = p;
  const last = W - 1;
  const pattern = new Int8Array(W * n);
  const fixedGames: Pair[][] = Array.from({ length: W }, () => []);
  const fixed = new Uint8Array(W);
  // Locked games keep their teams' time that week
  const lockedTeam = new Uint8Array(W * n);
  for (const g of p.locks) {
    pattern[g.week * n + g.home] = pattern[g.week * n + g.away] = Math.floor(g.cell / C);
    lockedTeam[g.week * n + g.home] = lockedTeam[g.week * n + g.away] = 1;
    fixedGames[g.week].push([g.home, g.away]);
  }
  /** The week's other teams at random times (or the start schedule's), around the locked ones; returns them by time. */
  const fillWeek = (w: number): number[][] => {
    if (start) {
      const bySlot: number[][] = Array.from({ length: S }, () => []);
      for (let t = 0; t < n; t++) {
        if (lockedTeam[w * n + t]) continue;
        pattern[w * n + t] = start.slot[w * n + t];
        // Its opponent right after it, so week 1 keeps the start's games
        if (t < start.opp[w * n + t]) bySlot[pattern[w * n + t]].push(t, start.opp[w * n + t]);
      }
      return bySlot;
    }
    const room = new Array<number>(S).fill(2 * C);
    for (let t = 0; t < n; t++) if (lockedTeam[w * n + t]) room[pattern[w * n + t]]--;
    const order = [...Array(n).keys()].filter((t) => !lockedTeam[w * n + t]);
    shuffleInPlace(order, r);
    const bySlot: number[][] = Array.from({ length: S }, () => []);
    let s = 0;
    for (const t of order) {
      while (room[s] === 0) s++;
      room[s]--;
      pattern[w * n + t] = s;
      bySlot[s].push(t);
    }
    return bySlot;
  };

  if (layout >= 0) {
    for (const g of p.layouts[layout]) {
      const s = Math.floor(g.cell / C);
      pattern[g.home] = pattern[g.away] = s;
      fixedGames[0].push([g.home, g.away]);
    }
    fixed[0] = 1;
  } else if (p.mirror) {
    // Week 1 isn't set but the final week mirrors it: pick a random week 1 (around its locked games) and keep it
    for (const m of fillWeek(0)) for (let i = 0; i < m.length; i += 2) fixedGames[0].push([m[i], m[i + 1]]);
    fixed[0] = 1;
  }
  if (p.mirror) {
    for (let t = 0; t < n; t++) pattern[last * n + t] = S - 1 - pattern[t];
    fixedGames[last] = fixedGames[0].map(([a, b]) => [a, b]);
    fixed[last] = 1;
  }
  for (let w = 0; w < W; w++) {
    if (fixed[w]) continue;
    fillWeek(w);
    if (fixedGames[w].length === p.games) fixed[w] = 1;
  }
  const free = [...Array(W).keys()].filter((w) => !fixed[w]);
  if (!free.length) return { patterns: [pattern], games: fixedGames };

  const weight = weightsFor(p, ["time_split", "keep_apart", "time_streaks", "time_b2b", "dated_requests", "season_requests"], n * W + 1);
  const wt = (rule: Rule) => weight.get(rule) ?? 0;
  const lastSlot = S - 1;
  const counts = new Int16Array(S);

  // Each team's opponents for the week 1 and final-week games, which are fixed
  const pinnedOpp = new Int16Array(W * n).fill(-1);
  for (let w = 0; w < W; w++)
    for (const [a, b] of fixedGames[w]) {
      pinnedOpp[w * n + a] = b;
      pinnedOpp[w * n + b] = a;
    }
  const matchOf = new Int16Array(n);
  const seen = new Uint8Array(n);
  const adj: number[] = [];

  /**
   * How far the pattern is from holding a round robin: for each team and cycle, the weeks that can't be given
   * different opponents at the same time (a bipartite matching of weeks to opponents). Zero is necessary, not
   * quite enough; the matchups step checks the rest.
   */
  const shortfall = (): number => {
    let short = 0;
    for (let c = 0; c < p.cycles; c++) {
      const w0 = c * p.rounds;
      const len = p.cycleLength[c];
      for (let t = 0; t < n; t++) {
        // Opponents already used by fixed weeks in this cycle
        let usedOpp = 0;
        for (let w = w0; w < w0 + len; w++) if (pinnedOpp[w * n + t] >= 0) usedOpp |= 1 << pinnedOpp[w * n + t];
        adj.length = 0;
        for (let w = w0; w < w0 + len; w++) {
          if (pinnedOpp[w * n + t] >= 0) continue;
          let m = 0;
          const x = pattern[w * n + t];
          for (let o = 0; o < n; o++)
            if (o !== t && !(usedOpp & (1 << o)) && pinnedOpp[w * n + o] < 0 && pattern[w * n + o] === x) m |= 1 << o;
          adj.push(m);
        }
        matchOf.fill(-1);
        let size = 0;
        for (let i = 0; i < adj.length; i++) {
          seen.fill(0);
          if (augment(i)) size++;
        }
        short += adj.length - size;
      }
    }
    return short;
  };
  const augment = (i: number): boolean => {
    let m = adj[i];
    while (m) {
      const o = 31 - Math.clz32(m & -m);
      m &= m - 1;
      if (seen[o]) continue;
      seen[o] = 1;
      if (matchOf[o] < 0 || augment(matchOf[o])) {
        matchOf[o] = i;
        return true;
      }
    }
    return false;
  };

  // Exact check, per cycle: is there a round robin at all? Every perfect matching of a time slot's free teams, as
  // positions, by how many there are
  const templates = matchingsUpTo(2 * C);
  const used = new Uint8Array(n * n);
  const groups: number[][] = Array.from({ length: S }, () => []);
  /** Is there a round robin for every cycle, with no rematch too soon? Searched in week order. */
  const prevOpp = new Int16Array(W * n);
  const feasible = (): boolean => {
    let nodes = 0;
    for (let w = 0; w < W; w++)
      for (const [a, b] of fixedGames[w]) {
        prevOpp[w * n + a] = b;
        prevOpp[w * n + b] = a;
      }
    const week = (w: number): boolean => {
      if (w === W) return true;
      if (w % p.rounds === 0) {
        // A new cycle: every pair is available again (fixed games of this cycle stay taken)
        const saved = used.slice();
        used.fill(0);
        for (let x = w; x < Math.min(W, w + p.rounds); x++) for (const [a, b] of fixedGames[x]) used[a * n + b] = used[b * n + a] = 1;
        const ok = weekInCycle(w);
        used.set(saved);
        return ok;
      }
      return weekInCycle(w);
    };
    const notRematch = (w: number, a: number, b: number) => {
      for (let k = 1; k < p.gap && k <= w; k++) if (prevOpp[(w - k) * n + a] === b) return false;
      return true;
    };
    const weekInCycle = (w: number): boolean => {
      if (++nodes > 50_000) return false;
      for (const [a, b] of fixedGames[w]) if (!notRematch(w, a, b)) return false;
      if (fixedGames[w].length === p.games) return week(w + 1);
      for (const g of groups) g.length = 0;
      for (let t = 0; t < n; t++) if (pinnedOpp[w * n + t] < 0) groups[pattern[w * n + t]].push(t);
      const members = groups.map((g) => g.slice());
      const slot = (s: number): boolean => {
        if (s === S) {
          // The week after must not repeat these games either (checked when it's a fixed week)
          return week(w + 1);
        }
        const m = members[s];
        for (const pairs of templates[m.length]) {
          let ok = true;
          for (const [x, y] of pairs) if (used[m[x] * n + m[y]] || !notRematch(w, m[x], m[y])) ok = false;
          if (!ok) continue;
          for (const [x, y] of pairs) {
            used[m[x] * n + m[y]] = used[m[y] * n + m[x]] = 1;
            prevOpp[w * n + m[x]] = m[y];
            prevOpp[w * n + m[y]] = m[x];
          }
          const found = slot(s + 1);
          for (const [x, y] of pairs) used[m[x] * n + m[y]] = used[m[y] * n + m[x]] = 0;
          if (found) return true;
        }
        return false;
      };
      return slot(0);
    };
    used.fill(0);
    return week(0);
  };

  /** Whether the pattern holds a round robin, as a count to bring down to zero. */
  const unfit = (): number => shortfall() || (feasible() ? 0 : 1);
  /** The time rules alone. */
  const timeCost = (): number => {
    let total = 0;
    for (let t = 0; t < n; t++) {
      counts.fill(0);
      let prev = -1;
      let prev2 = -1;
      let b2b = 0;
      let streaks = 0;
      for (let w = 0; w < W; w++) {
        const x = pattern[w * n + t];
        counts[x]++;
        if (x === prev) {
          b2b++;
          if (x === prev2) streaks++;
        }
        prev2 = prev;
        prev = x;
      }
      const cap = Math.ceil(W / S);
      for (let s = 0; s < S; s++) if (counts[s] > cap) total += (counts[s] - cap) * wt("time_split");
      total += streaks * wt("time_streaks") + b2b * wt("time_b2b");
    }
    // Kept-apart teams sharing a time: fine only in the one week a cycle they can play each other
    for (const [a, b] of p.apart) {
      for (let c = 0; c < p.cycles; c++) {
        let shared = 0;
        for (let w = c * p.rounds; w < c * p.rounds + p.cycleLength[c]; w++) if (pattern[w * n + a] === pattern[w * n + b]) shared++;
        if (shared > 1) total += (shared - 1) * wt("keep_apart");
      }
    }
    for (const q of p.dated) {
      if (q.kind === "bye") continue; // nobody sits out on a full night
      const x = pattern[q.week * n + q.team];
      if (q.kind === "early" ? x !== 0 : x !== lastSlot) total += q.weight * wt("dated_requests");
    }
    for (const q of p.season) {
      for (let w = 0; w < W; w++) {
        const x = pattern[w * n + q.team];
        if (q.kind === "early" ? x !== 0 : x !== lastSlot) total += wt("season_requests");
      }
    }
    return total;
  };

  const swap = (w: number, a: number, b: number) => {
    const x = pattern[w * n + a];
    pattern[w * n + a] = pattern[w * n + b];
    pattern[w * n + b] = x;
  };

  const reversed = new Int16Array(W);
  /** A random move: two teams trade times in one week, or (mostly) in two weeks at once. */
  const propose = (): [number, number, number, number] | null => {
    const w1 = free[r.int(free.length)];
    const a = r.int(n);
    const b = r.int(n);
    if (lockedTeam[w1 * n + a] || lockedTeam[w1 * n + b]) return null;
    const x = pattern[w1 * n + a];
    const y = pattern[w1 * n + b];
    if (x === y) return null;
    if (r.next() >= 0.8) return [w1, -1, a, b];
    // In two weeks, the second one where the two teams' times are the other way round: splits and slot sizes stay
    // exactly as they were
    let k = 0;
    for (const w of free)
      if (w !== w1 && !lockedTeam[w * n + a] && !lockedTeam[w * n + b] && pattern[w * n + a] === y && pattern[w * n + b] === x)
        reversed[k++] = w;
    return k ? [w1, reversed[r.int(k)], a, b] : null;
  };
  const apply = ([w1, w2, a, b]: [number, number, number, number]) => {
    swap(w1, a, b);
    if (w2 >= 0) swap(w2, a, b);
  };

  // Cost of a pattern that can't hold a round robin (or wasn't proven to within the search budget): more than the
  // time rules can ever add up to
  const FEASIBLE = Math.max(1, ...weight.values()) * (n * W + 1) * 2;
  let cur = unfit() * FEASIBLE + timeCost();
  let best = cur;
  let bestPattern = pattern.slice();
  const t0 = wt("time_streaks") * fullTuning.hot + 1;
  const t1 = wt("time_b2b") * fullTuning.cold + 0.01;
  for (let it = 0; it < moves; it++) {
    const temp = t0 * Math.pow(t1 / t0, it / moves);
    const m = propose();
    if (!m) continue;
    apply(m);
    // Once the pattern holds a round robin, judge the time rules first and check the (slower) round robin only for
    // a move worth taking: a pattern that can't hold one is never taken then
    const fits = cur < FEASIBLE;
    let c = timeCost();
    if (!fits) c += unfit() * FEASIBLE;
    let take = c <= cur || r.next() < Math.exp((cur - c) / temp);
    if (take && fits && unfit()) take = false;
    if (take) {
      cur = c;
      if (c < best) {
        best = c;
        bestPattern = pattern.slice();
      }
    } else apply(m);
  }
  if (best >= FEASIBLE) return null;

  // Walk the best plateau: moves that keep the time rules exactly as good give other patterns, which the courts may
  // suit better
  pattern.set(bestPattern);
  const patterns = [bestPattern];
  // Each pattern kept costs a round robin search and exact courts later, so quick previews keep fewer
  const keep = Math.min(PATTERNS, Math.ceil(moves / MOVES_PER_PATTERN));
  for (let it = 0, since = 0; it < moves * WALK && patterns.length < keep; it++) {
    const m = propose();
    if (!m) continue;
    apply(m);
    if (timeCost() !== best || unfit()) {
      apply(m);
      continue;
    }
    if (++since >= PATTERN_STEP) {
      patterns.push(pattern.slice());
      since = 0;
    }
  }
  return { patterns, games: fixedGames };
}

function shuffleInPlace<T>(a: T[], r: Rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = r.int(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
}

// ---------------------------------------------------------------------------
// 2. Matchups: a round robin that fits the pattern
// ---------------------------------------------------------------------------
const SOLUTIONS = 400;
/** Time searches per week 1 lineup. */
const ATTEMPTS = 6;
/** Effort per time search, below which there are fewer. */
const ATTEMPT_MOVES = 40_000;
/** Round robins kept per time pattern, for the courts to choose from. */
const ROUND_ROBINS = 4;
const NODES = 3_000_000;

function matchups(p: Problem, pattern: Int8Array, fixedGames: Pair[][], keep: number): Pair[][][] {
  const { n, slots: S, weeks: W } = p;
  const games: Pair[][] = fixedGames.map((g) => g.map(([a, b]) => [a, b] as Pair));
  const templates = matchingsUpTo(2 * p.courts);
  const used = new Uint8Array(n * n);
  const opp = new Int16Array(W * n).fill(-1);
  for (let w = 0; w < W; w++)
    for (const [a, b] of games[w]) {
      opp[w * n + a] = b;
      opp[w * n + b] = a;
    }

  // Kept-apart teams at the same time are fine only in the week they play each other
  const apartCost = (w: number) => {
    let cost = 0;
    for (const [a, b] of p.apart) if (pattern[w * n + a] === pattern[w * n + b] && opp[w * n + a] !== b) cost++;
    return cost;
  };

  let best = Infinity;
  let found: Pair[][][] = [];
  let solutions = 0;
  let nodes = 0;
  const chosen: Pair[][] = games.map((g) => g.slice());

  const startCycle = (w: number) => {
    used.fill(0);
    for (let x = w; x < Math.min(W, w + p.rounds); x++) for (const [a, b] of games[x]) used[a * n + b] = used[b * n + a] = 1;
  };
  const metBefore = (w: number, a: number, b: number) => {
    for (let k = 1; k < p.gap && k <= w; k++) if (opp[(w - k) * n + a] === b) return true;
    return false;
  };
  // Later weeks' opponents are only their fixed games' while this week is picked
  const rematch = (w: number, a: number, b: number) => {
    for (let k = 1; k < p.gap && w + k < W; k++) if (opp[(w + k) * n + a] === b) return true;
    return metBefore(w, a, b);
  };

  const week = (w: number, sofar: number) => {
    if (solutions >= SOLUTIONS || nodes > NODES || sofar > best) return;
    if (w === W) {
      solutions++;
      if (sofar < best) {
        best = sofar;
        found = [];
      }
      if (found.length < keep) found.push(chosen.map((g) => g.slice()));
      return;
    }
    nodes++;
    let saved: Uint8Array | null = null;
    if (w % p.rounds === 0) {
      saved = used.slice();
      startCycle(w);
    }
    // A fixed game too soon after the pair's last: no round robin this way
    const repeats = games[w].some(([a, b]) => metBefore(w, a, b));
    if (repeats) {
      if (saved) used.set(saved);
      return;
    }
    if (games[w].length === p.games) {
      week(w + 1, sofar + apartCost(w));
    } else {
      const members: number[][] = Array.from({ length: S }, () => []);
      for (let t = 0; t < n; t++) if (opp[w * n + t] < 0) members[pattern[w * n + t]].push(t);
      const combo: Pair[] = [];
      const pick = (s: number) => {
        if (s === S) {
          chosen[w] = [...games[w], ...combo];
          week(w + 1, sofar + apartCost(w));
          return;
        }
        const m = members[s];
        for (const pairs of templates[m.length]) {
          if (pairs.some(([x, y]) => used[m[x] * n + m[y]] || rematch(w, m[x], m[y]))) continue;
          for (const [x, y] of pairs) {
            used[m[x] * n + m[y]] = used[m[y] * n + m[x]] = 1;
            opp[w * n + m[x]] = m[y];
            opp[w * n + m[y]] = m[x];
            combo.push([m[x], m[y]]);
          }
          pick(s + 1);
          for (const [x, y] of pairs) {
            used[m[x] * n + m[y]] = used[m[y] * n + m[x]] = 0;
            opp[w * n + m[x]] = opp[w * n + m[y]] = -1;
          }
          combo.length -= pairs.length;
        }
      };
      pick(0);
      chosen[w] = games[w].slice();
    }
    if (saved) used.set(saved);
  };
  week(0, 0);
  return found;
}

// ---------------------------------------------------------------------------
// 3. Courts and home/away
// ---------------------------------------------------------------------------
/** `screen`: only comparing schedules, so no home/away search when the courts are proven best. */
function courtsAndHome(p: Problem, r: Rng, layout: number, pattern: Int8Array, games: Pair[][], moves: number, screen = false): Laid {
  const { n, weeks: W, slots: S, courts: C } = p;
  const last = W - 1;
  // court[w][g] and home team of games[w][g]
  const court: Int8Array[] = [];
  const homeFirst: Uint8Array[] = [];
  const fixedPlaces = (w: number) => (w === 0 && layout >= 0) || (p.mirror && w === last);

  const places = lockedPlaces(p);
  // locked[w][g]: the game's court and home team can't change
  const locked: Uint8Array[] = [];
  for (let w = 0; w < W; w++) {
    const g = games[w];
    court.push(new Int8Array(g.length));
    homeFirst.push(new Uint8Array(g.length));
    locked.push(new Uint8Array(g.length));
    const taken = new Uint8Array(S * C);
    g.forEach(([a, b], i) => {
      const place = places.get(placeKey(n, w, a, b));
      if (!place) return;
      locked[w][i] = 1;
      court[w][i] = place.cell % C;
      taken[place.cell] = 1;
      homeFirst[w][i] = place.home === a ? 1 : 0;
    });
    g.forEach(([a], i) => {
      if (locked[w][i]) return;
      const s = pattern[w * n + a];
      let c = 0;
      while (taken[s * C + c]) c++;
      taken[s * C + c] = 1;
      court[w][i] = c;
      homeFirst[w][i] = r.next() < 0.5 ? 1 : 0;
    });
  }
  if (layout >= 0) {
    games[0].forEach(([a, b], i) => {
      const lg = p.layouts[layout].find((x) => (x.home === a && x.away === b) || (x.home === b && x.away === a))!;
      court[0][i] = lg.cell % C;
      homeFirst[0][i] = lg.home === a ? 1 : 0;
    });
  }
  const mirrorWeek = () => {
    if (!p.mirror) return;
    games[0].forEach(([a, b], i) => {
      const j = games[last].findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
      court[last][j] = C - 1 - court[0][i];
      const firstIsA = games[last][j][0] === a;
      homeFirst[last][j] = (homeFirst[0][i] === 1) === firstIsA ? 0 : 1;
    });
  };
  mirrorWeek();
  // Courts solved exactly where the search is small enough; then only home/away is left to search
  const exact = exactCourts(p, layout, pattern, games, screen ? SCREEN_NODES : EXACT_NODES);
  if (exact) for (let w = 0; w < W; w++) court[w].set(exact.courts[w]);
  const proven = exact?.proven ?? false;
  if (proven && screen) moves = 0;

  // Gentle weights, so the search can pass through a broken split on its way somewhere better; the best is still
  // judged strictly in rule order
  const courtRules: Rule[] = p.rules.filter((x) => ["court_split", "court_streaks", "court_b2b", "home_away"].includes(x));
  const weight = weightsFor(p, courtRules, fullTuning.courtBase);
  const wt = (rule: Rule) => weight.get(rule) ?? 0;
  const parts = new Map<Rule, number>();
  const seqCourt = new Int8Array(W * n);
  const seqHome = new Int8Array(W * n);
  const cost = () => {
    for (let w = 0; w < W; w++) {
      games[w].forEach(([a, b], i) => {
        seqCourt[w * n + a] = seqCourt[w * n + b] = court[w][i];
        seqHome[w * n + a] = homeFirst[w][i];
        seqHome[w * n + b] = 1 - homeFirst[w][i];
      });
    }
    let split = 0;
    let streaks = 0;
    let b2b = 0;
    let homeAway = 0;
    const counts = new Int16Array(C);
    for (let t = 0; t < n; t++) {
      counts.fill(0);
      let home = 0;
      let prev = -1;
      let prev2 = -1;
      for (let w = 0; w < W; w++) {
        const x = seqCourt[w * n + t];
        counts[x]++;
        home += seqHome[w * n + t];
        if (x === prev) {
          b2b++;
          if (x === prev2) streaks++;
        }
        prev2 = prev;
        prev = x;
      }
      const cap = Math.ceil(W / C);
      for (let c = 0; c < C; c++) if (counts[c] > cap) split += counts[c] - cap;
      const hc = Math.ceil(W / 2);
      if (home > hc) homeAway += home - hc;
      if (W - home > hc) homeAway += W - home - hc;
    }
    parts.set("court_split", split).set("court_streaks", streaks).set("court_b2b", b2b).set("home_away", homeAway);
    return split * wt("court_split") + streaks * wt("court_streaks") + b2b * wt("court_b2b") + homeAway * wt("home_away");
  };
  const lexParts = () => courtRules.map((x) => parts.get(x)!);

  const free = [...Array(W).keys()].filter((w) => !fixedPlaces(w) && !(p.mirror && layout < 0 && w === last));
  // Without a locked lineup, week 1's places are free, and the mirrored final week follows them
  let cur = cost();
  let best = lexParts();
  let bestCourt = court.map((x) => x.slice());
  let bestHome = homeFirst.map((x) => x.slice());
  const t0 = wt("court_streaks") * fullTuning.courtHot + 1;
  const t1 = wt("court_b2b") * fullTuning.cold + 0.01;
  for (let it = 0; it < moves && free.length; it++) {
    const temp = t0 * Math.pow(t1 / t0, it / moves);
    const w = free[r.int(free.length)];
    const i = r.int(games[w].length);
    if (locked[w][i]) continue;
    let undo: () => void;
    if (!proven && r.next() < 0.7) {
      // Two games at the same time trade courts
      const s = pattern[w * n + games[w][i][0]];
      const same = games[w].map((g, j) => j).filter((j) => j !== i && !locked[w][j] && pattern[w * n + games[w][j][0]] === s);
      if (!same.length) continue;
      const j = same[r.int(same.length)];
      [court[w][i], court[w][j]] = [court[w][j], court[w][i]];
      undo = () => ([court[w][i], court[w][j]] = [court[w][j], court[w][i]]);
    } else {
      homeFirst[w][i] ^= 1;
      undo = () => (homeFirst[w][i] ^= 1);
    }
    if (w === 0) mirrorWeek();
    const c = cost();
    if (c <= cur || r.next() < Math.exp((cur - c) / temp)) {
      cur = c;
      const v = lexParts();
      if (lexLess(v, best)) {
        best = v;
        bestCourt = court.map((x) => x.slice());
        bestHome = homeFirst.map((x) => x.slice());
      }
    } else {
      undo();
      if (w === 0) mirrorWeek();
    }
  }

  const size = W * n;
  const L: Laid = { slot: new Int16Array(size), court: new Int16Array(size), home: new Int8Array(size), opp: new Int16Array(size) };
  for (let w = 0; w < W; w++) {
    games[w].forEach(([a, b], i) => {
      const s = pattern[w * n + a];
      const h = bestHome[w][i] === 1;
      for (const [t, o, isHome] of [
        [a, b, h],
        [b, a, !h],
      ] as const) {
        L.slot[w * n + t] = s;
        L.court[w * n + t] = bestCourt[w][i];
        L.home[w * n + t] = isHome ? 1 : 0;
        L.opp[w * n + t] = o;
      }
    });
  }
  return L;
}

/** Most court orders a week may have (per time slot, multiplied) for the exact court search; and its state budget. */
const EXACT_CHOICES = 8;
const EXACT_NODES = 200_000;
/** The exact court search's budget while only comparing schedules, of which there can be hundreds */
const SCREEN_NODES = 20_000;

/**
 * @internal exported for tests
 *
 * The best courts: a week's courts are one order of the games at each time, and streaks and back-to-backs only look
 * two weeks back, so a search over the weeks (cheapest orders first, each team kept within the even split) with a
 * lower bound for the weeks left finds the best for the court split, streaks and back-to-backs, in rule order.
 * `proven` is false when the search ran out of budget: the best found then, for courtsAndHome's search to start from.
 * Null when a week has too many orders (more courts), the split ranks below the streaks or back-to-backs, or no even
 * split exists; courtsAndHome's search takes over then.
 */
export function exactCourts(
  p: Problem,
  layout: number,
  pattern: Int8Array,
  games: Pair[][],
  budget = EXACT_NODES,
): { courts: Int8Array[]; proven: boolean } | null {
  const { n, weeks: W, courts: C } = p;
  const last = W - 1;
  const order = p.rules.filter((x) => x === "court_split" || x === "court_streaks" || x === "court_b2b");
  const capped = order.includes("court_split");
  if (capped && order[0] !== "court_split") return null;
  const ranked = order.filter((x) => x !== "court_split");
  if (!ranked.length) return null;
  const big = n * W + 1;
  const streakWeight = ranked[0] === "court_streaks" ? big : 1;
  const b2bWeight = ranked[0] === "court_b2b" ? big : 1;
  const cap = capped ? Math.ceil(W / C) : W;
  // A week-1 order the final week must mirror, when week 1 isn't locked
  const linked = p.mirror && layout < 0;

  const places = lockedPlaces(p);
  // choices[w][x][t] = team t's court in week w under order x (locked games on their own court)
  const choices: Int8Array[][] = [];
  for (let w = 0; w < W; w++) {
    if (w === 0 && layout >= 0) {
      const tc = new Int8Array(n);
      for (const g of p.layouts[layout]) tc[g.home] = tc[g.away] = g.cell % C;
      choices.push([tc]);
      continue;
    }
    if (p.mirror && w === last) {
      choices.push(choices[0].map((tc) => tc.map((c) => C - 1 - c)));
      continue;
    }
    let week: Int8Array[] = [new Int8Array(n)];
    for (let s = 0; s < p.slots; s++) {
      const inSlot = games[w].filter(([a]) => pattern[w * n + a] === s);
      const next: Int8Array[] = [];
      const fit = inSlot.map(([a, b]) => places.get(placeKey(n, w, a, b))?.cell);
      for (const perm of permutations(inSlot.length, C)) {
        if (perm.some((c, i) => fit[i] !== undefined && fit[i]! % C !== c)) continue;
        for (const tc of week) {
          const x = tc.slice();
          inSlot.forEach(([a, b], i) => (x[a] = x[b] = perm[i]));
          next.push(x);
        }
      }
      week = next;
      if (week.length > EXACT_CHOICES) return null;
    }
    choices.push(week);
  }

  // Each order's cost given the two weeks before: add[w][(y * K + x) * K + z] for order y in week w, x the week
  // before and z the week before that
  const K = Math.max(...choices.map((c) => c.length));
  const add: Int32Array[] = choices.map((cw, w) => {
    const table = new Int32Array(K * K * K);
    if (w === 0) return table;
    cw.forEach((tc, y) =>
      choices[w - 1].forEach((before, x) => {
        const zs = w >= 2 ? choices[w - 2].length : 1;
        for (let z = 0; z < zs; z++) {
          let cost = 0;
          for (let t = 0; t < n; t++)
            if (tc[t] === before[t]) {
              cost += b2bWeight;
              if (w >= 2 && tc[t] === choices[w - 2][z][t]) cost += streakWeight;
            }
          table[(y * K + x) * K + z] = cost;
        }
      }),
    );
    return table;
  });
  const allowed = (w: number, y: number, first: number) => !(linked && w === last && y !== first);
  // rest[w][(x * K + z) * K + f]: the least the weeks after w can cost, ignoring the split, with order x in week w,
  // z the week before, f week 1's (a lower bound for the search below)
  const F = linked ? K : 1;
  const rest: Float64Array[] = new Array(W);
  rest[last] = new Float64Array(K * K * F);
  for (let w = last - 1; w >= 0; w--) {
    const table = new Float64Array(K * K * F).fill(Infinity);
    for (let x = 0; x < choices[w].length; x++)
      for (let z = 0; z < (w >= 1 ? choices[w - 1].length : 1); z++)
        for (let f = 0; f < F; f++)
          for (let y = 0; y < choices[w + 1].length; y++) {
            if (!allowed(w + 1, y, f)) continue;
            const c = add[w + 1][(y * K + x) * K + z] + rest[w + 1][(y * K + x) * F + f];
            if (c < table[(x * K + z) * F + f]) table[(x * K + z) * F + f] = c;
          }
    rest[w] = table;
  }

  // Branch and bound over the weeks, cheapest orders first, keeping each team within the split
  const counts = new Int16Array(n * C);
  const path = new Int8Array(W);
  let best = Infinity;
  let bestPath: Int8Array | null = null;
  let nodes = 0;
  let exhausted = false;
  const place = (w: number, y: number, sign: number) => {
    let ok = true;
    const tc = choices[w][y];
    for (let t = 0; t < n; t++) if ((counts[t * C + tc[t]] += sign) > cap) ok = false;
    return ok;
  };
  const search = (w: number, cost: number, f: number) => {
    if (w === W) {
      if (cost < best) {
        best = cost;
        bestPath = path.slice();
      }
      return;
    }
    if (++nodes > budget) {
      exhausted = true;
      return;
    }
    const x = w >= 1 ? path[w - 1] : 0;
    const z = w >= 2 ? path[w - 2] : 0;
    const options: [number, number][] = [];
    for (let y = 0; y < choices[w].length; y++) {
      if (w > 0 && !allowed(w, y, f)) continue;
      const fy = linked && w === 0 ? y : f;
      const c = cost + add[w][(y * K + x) * K + z];
      const bound = c + rest[w][(y * K + (w >= 1 ? x : 0)) * F + fy];
      if (bound < best) options.push([y, c]);
    }
    options.sort((a, b) => a[1] + rest[w][(a[0] * K + x) * F + f] - (b[1] + rest[w][(b[0] * K + x) * F + f]));
    for (const [y, c] of options) {
      const fy = linked && w === 0 ? y : f;
      if (c + rest[w][(y * K + (w >= 1 ? x : 0)) * F + fy] >= best) continue;
      path[w] = y;
      if (place(w, y, 1)) search(w + 1, c, fy);
      place(w, y, -1);
    }
  };
  search(0, 0, 0);
  if (!bestPath) return null;
  const chosen: Int8Array = bestPath;
  return { courts: games.map((g, w) => Int8Array.from(g, ([a]) => choices[w][chosen[w]][a])), proven: !exhausted };
}

/** Every order of `k` distinct courts out of `c`. */
function permutations(k: number, c: number): number[][] {
  if (k === 0) return [[]];
  const out: number[][] = [];
  for (const rest of permutations(k - 1, c)) for (let x = 0; x < c; x++) if (!rest.includes(x)) out.push([...rest, x]);
  return out;
}
