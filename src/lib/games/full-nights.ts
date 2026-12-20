/**
 * The schedule generator for full nights: an even number of teams that fill every court in every time slot (BVLA:
 * 8 teams, 2 times × 2 courts). Called by season-solver.ts, which falls back to its general search otherwise.
 *
 * On a full night the two teams in a game share a time, so the time rules (splits, streaks, back-to-backs, kept-apart
 * teams, early/late requests) depend only on which teams play at which time each week: the time pattern. So it works
 * in three steps, the way the rules are ranked:
 *
 * 1. Time pattern: search each team's week-by-week times directly. The main move swaps two teams' times in two weeks
 *    at once, which keeps every team's split and every time slot's size exactly as they were.
 * 2. Matchups: fit a round robin to the pattern (teams only play others at the same time that week), by backtracking,
 *    preferring games between kept-apart teams in the weeks they share a time, and no rematch in back-to-back weeks.
 * 3. Courts and home/away: a small search over which game takes which court, and who's home.
 *
 * Pure and seeded, like the rest of the solver.
 */
import type { Laid, Problem, Rng, Rule } from "./season-solver";

type Pair = [number, number];

interface Plan {
  /** pattern[w * n + t] = time slot */
  pattern: Int8Array;
  /** per week: the games, as team pairs */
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

/** Lexicographic-ish weights from the league's rule order: each rule counts `base` times the one below it. */
function weightsFor(p: Problem, rules: Rule[], base: number): Map<Rule, number> {
  const ranked = p.rules.filter((r) => rules.includes(r));
  return new Map(ranked.map((r, i) => [r, Math.pow(base, ranked.length - 1 - i)]));
}

const FEASIBLE = 1e9;
/** Search settings, tuned on BVLA's Spring 2027 setup. */
const fullTuning = { base: 20, hot: 3, cold: 0.1, courtBase: 4, courtHot: 3 }; // pairs that never share a time in a cycle can't meet in it: the round robin would be impossible

export function solveFullNights(p: Problem, r: Rng, effort: number, judge: (L: Laid) => number[]): Laid | null {
  const lex = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };
  let best: { L: Laid; v: number[] } | null = null;
  const layouts = p.layouts.length ? p.layouts.map((_, i) => i) : [-1];
  const share = Math.round(effort / layouts.length);
  for (const layout of layouts) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const plan = timePattern(p, r, layout, share);
      if (!plan) continue;
      // Several equally good round robins for this pattern: courts work out better on some than others
      const options = matchups(p, plan, 12);
      let pick: { L: Laid; v: number[]; games: Pair[][] } | null = null;
      for (const games of options) {
        const L = courtsAndHome(
          p,
          r,
          layout,
          plan.pattern,
          games.map((g) => g.slice()),
          Math.round(share / 8),
        );
        const v = judge(L);
        if (!pick || lex(v, pick.v)) pick = { L, v, games };
      }
      if (!pick) continue;
      const L = courtsAndHome(p, r, layout, plan.pattern, pick.games, share);
      for (const cand of [pick.L, L]) {
        const v = judge(cand);
        if (!best || lex(v, best.v)) best = { L: cand, v };
      }
    }
  }
  return best?.L ?? null;
}

// ---------------------------------------------------------------------------
// 1. Time pattern
// ---------------------------------------------------------------------------
function timePattern(p: Problem, r: Rng, layout: number, moves: number): Plan | null {
  const { n, weeks: W, slots: S, courts: C } = p;
  const last = W - 1;
  const pattern = new Int8Array(W * n);
  const fixedGames: Pair[][] = Array.from({ length: W }, () => []);
  const fixed = new Uint8Array(W);

  if (layout >= 0) {
    for (const g of p.layouts[layout]) {
      const s = Math.floor(g.cell / C);
      pattern[g.home] = pattern[g.away] = s;
      fixedGames[0].push([g.home, g.away]);
    }
    fixed[0] = 1;
  } else if (p.mirror) {
    // Week 1 isn't locked but the final week mirrors it: pick a random week 1 and keep it
    const order = Array.from({ length: n }, (_, i) => i);
    shuffleInPlace(order, r);
    order.forEach((t, i) => (pattern[t] = Math.floor(i / (2 * C))));
    for (let i = 0; i < n; i += 2) fixedGames[0].push([order[i], order[i + 1]]);
    fixed[0] = 1;
  }
  if (p.mirror) {
    for (let t = 0; t < n; t++) pattern[last * n + t] = S - 1 - pattern[t];
    fixedGames[last] = fixedGames[0].map(([a, b]) => [a, b]);
    fixed[last] = 1;
  }
  for (let w = 0; w < W; w++) {
    if (fixed[w]) continue;
    const order = Array.from({ length: n }, (_, i) => i);
    shuffleInPlace(order, r);
    order.forEach((t, i) => (pattern[w * n + t] = Math.floor(i / (2 * C))));
  }
  const free = [...Array(W).keys()].filter((w) => !fixed[w]);
  if (!free.length) return { pattern, games: fixedGames };

  const weight = weightsFor(
    p,
    ["time_split", "keep_apart", "time_streaks", "time_b2b", "dated_requests", "season_requests"],
    fullTuning.base,
  );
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
          for (let o = 0; o < n; o++) if (o !== t && !(usedOpp & (1 << o)) && pattern[w * n + o] === x) m |= 1 << o;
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

  // Exact check, per cycle: is there a round robin at all? Every perfect matching of a time slot's teams, as positions
  const template = matchingsOf(Array.from({ length: 2 * C }, (_, i) => i));
  const used = new Uint8Array(n * n);
  const groups: number[][] = Array.from({ length: S }, () => []);
  /** Is there a round robin for every cycle, with no rematch in back-to-back weeks? Searched in week order. */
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
    const notRematch = (w: number, a: number, b: number) => w === 0 || prevOpp[(w - 1) * n + a] !== b;
    const weekInCycle = (w: number): boolean => {
      if (++nodes > 50_000) return false;
      if (fixedGames[w].length) {
        for (const [a, b] of fixedGames[w]) if (!notRematch(w, a, b)) return false;
        return week(w + 1);
      }
      for (const g of groups) g.length = 0;
      for (let t = 0; t < n; t++) groups[pattern[w * n + t]].push(t);
      const members = groups.map((g) => g.slice());
      const slot = (s: number): boolean => {
        if (s === S) {
          // The week after must not repeat these games either (checked when it's a fixed week)
          return week(w + 1);
        }
        const m = members[s];
        for (const pairs of template) {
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

  const cost = (): number => {
    let short = shortfall();
    if (short === 0 && !feasible()) short = 1;
    let total = short * FEASIBLE;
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

  let cur = cost();
  let best = cur;
  let bestPattern = pattern.slice();
  const t0 = wt("time_streaks") * fullTuning.hot + 1;
  const t1 = wt("time_b2b") * fullTuning.cold + 0.01;
  for (let it = 0; it < moves; it++) {
    const temp = t0 * Math.pow(t1 / t0, it / moves);
    const w1 = free[r.int(free.length)];
    const a = r.int(n);
    const b = r.int(n);
    const x = pattern[w1 * n + a];
    const y = pattern[w1 * n + b];
    if (x === y) continue;
    let w2 = -1;
    if (r.next() < 0.8) {
      // Two teams trade times in two weeks: splits and slot sizes stay exactly as they were
      w2 = free[r.int(free.length)];
      if (w2 === w1 || pattern[w2 * n + a] !== y || pattern[w2 * n + b] !== x) continue;
    }
    swap(w1, a, b);
    if (w2 >= 0) swap(w2, a, b);
    const c = cost();
    if (c <= cur || r.next() < Math.exp((cur - c) / temp)) {
      cur = c;
      if (c < best) {
        best = c;
        bestPattern = pattern.slice();
      }
    } else {
      swap(w1, a, b);
      if (w2 >= 0) swap(w2, a, b);
    }
  }
  if (best >= FEASIBLE) return null;
  return { pattern: bestPattern, games: fixedGames };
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
const NODES = 3_000_000;

function matchups(p: Problem, plan: Plan, keep: number): Pair[][][] {
  const { n, slots: S, weeks: W } = p;
  const pattern = plan.pattern;
  const games: Pair[][] = plan.games.map((g) => g.map(([a, b]) => [a, b] as Pair));
  const template = matchingsOf(Array.from({ length: 2 * p.courts }, (_, i) => i));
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
  const rematch = (w: number, a: number, b: number) =>
    (w > 0 && opp[(w - 1) * n + a] === b) || (w + 1 < W && games[w + 1].length > 0 && opp[(w + 1) * n + a] === b);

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
    if (games[w].length) {
      if (!games[w].some(([a, b]) => w > 0 && opp[(w - 1) * n + a] === b)) week(w + 1, sofar + apartCost(w));
    } else {
      const members: number[][] = Array.from({ length: S }, () => []);
      for (let t = 0; t < n; t++) members[pattern[w * n + t]].push(t);
      const combo: Pair[] = [];
      const pick = (s: number) => {
        if (s === S) {
          chosen[w] = combo.slice();
          week(w + 1, sofar + apartCost(w));
          return;
        }
        const m = members[s];
        for (const pairs of template) {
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
      chosen[w] = [];
    }
    if (saved) used.set(saved);
  };
  week(0, 0);
  return found;
}

// ---------------------------------------------------------------------------
// 3. Courts and home/away
// ---------------------------------------------------------------------------
function courtsAndHome(p: Problem, r: Rng, layout: number, pattern: Int8Array, games: Pair[][], moves: number): Laid {
  const { n, weeks: W, slots: S, courts: C } = p;
  const last = W - 1;
  // court[w][g] and home team of games[w][g]
  const court: Int8Array[] = [];
  const homeFirst: Uint8Array[] = [];
  const fixedPlaces = (w: number) => (w === 0 && layout >= 0) || (p.mirror && w === last);

  for (let w = 0; w < W; w++) {
    const g = games[w];
    court.push(new Int8Array(g.length));
    homeFirst.push(new Uint8Array(g.length));
    const nextCourt = new Int8Array(S);
    g.forEach(([a], i) => {
      const s = pattern[w * n + a];
      court[w][i] = nextCourt[s]++;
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
  const lexLess = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };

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
    let undo: () => void;
    if (r.next() < 0.7) {
      // Two games at the same time trade courts
      const s = pattern[w * n + games[w][i][0]];
      const same = games[w].map((g, j) => j).filter((j) => j !== i && pattern[w * n + games[w][j][0]] === s);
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
