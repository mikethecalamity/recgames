import { rematchCost, type Laid, type Problem, type Rng } from "./season-solver";

/**
 * A search for one shape of season: every pair meets exactly twice, every team plays every week, and there are at most 2
 * times and 2 courts (8 teams for 14 weeks on 2 courts). The second half is the first one flipped (other time, other
 * court, home and away swapped) with its weeks in another order, so every split comes out even whatever the search does,
 * and it only has streaks, rematches and kept-apart teams left to work on.
 */

/** One run. Many runs beat longer ones: about 1 in 10 ends with no clash and no 3 weeks running. */
export const FLIP_MOVES = 1_000_000;
const HOT = 4;
const COLD = 0.3;
/** What each count costs; `first` and `second` are times and courts, in the order the even splits are ranked */
const COST = { rematch: 12, apart: 6, streak: { first: 2, second: 4 }, repeat: { first: 2, second: 1 } };

/** For each week of the second half, the week it has to flip because of its locked games (-1 = any); null = can't be done. */
function heldWeeks(p: Problem): number[] | null {
  const half = p.weeks / 2;
  const key = (week: number, flip: boolean) =>
    p.locks
      .filter((g) => g.week === week)
      .map((g) => (flip ? [p.cells - 1 - g.cell, g.away, g.home] : [g.cell, g.home, g.away]).join())
      .sort()
      .join(" ");
  const first = Array.from({ length: half }, (_, w) => key(w, false));
  const held = Array.from({ length: half }, (_, w) => {
    const k = key(half + w, true);
    return k ? first.indexOf(k) : -1;
  });
  const some = held.filter((w) => w >= 0);
  const late = new Set(p.locks.filter((g) => g.week >= half).map((g) => g.week));
  return some.length === late.size && new Set(some).size === some.length ? held : null;
}

/** The season `from` (its locked games in place) turned into a flipped one, or null when it isn't that shape of season. */
export function solveFlipped(p: Problem, r: Rng, moves: number, from: Laid): Laid | null {
  const { n, slots, courts: C, cells, weeks: W, apart } = p;
  const H = n - 1;
  if (n % 2 || W !== 2 * H || W > 14 || slots > 2 || C > 2 || cells !== n / 2) return null;
  if (p.mirror || p.layouts.length || p.dated.length || p.season.length) return null;
  const held = heldWeeks(p);
  if (!held) return null;

  const opp = from.opp.slice(0, H * n);
  const cell = Int16Array.from({ length: H * n }, (_, i) => from.slot[i] * C + from.court[i]);
  const stuck = new Uint8Array(H * n);
  for (const g of p.locks) if (g.week < H) stuck[g.week * n + g.home] = stuck[g.week * n + g.away] = 1;
  /** order[j]: the first-half week that week H + j flips */
  const rest = Array.from({ length: H }, (_, w) => w).filter((w) => !held.includes(w));
  const order = held.map((w) => (w >= 0 ? w : rest.shift()!));

  // A team's times (or courts) over the season are W bits: what every such pattern costs, worked out once
  const size = 1 << W;
  const repeats = new Uint8Array(size);
  const streaks = new Uint8Array(size);
  for (let m = 0; m < size; m++) {
    const as = ~(m ^ (m >> 1)) & (size / 2 - 1); // bit w: same in weeks w and w + 1
    for (let w = 0; w < W - 1; w++) {
      repeats[m] += (as >> w) & 1;
      streaks[m] += (as >> w) & (as >> (w + 1)) & 1;
    }
  }
  const timeFirst = p.rules.indexOf("time_split") < p.rules.indexOf("court_split");
  const [ft, fc] = timeFirst ? (["first", "second"] as const) : (["second", "first"] as const);
  const times = new Int32Array(n);
  const places = new Int32Array(n);
  let rematches = 0;
  let clashes = 0;
  const cost = () => {
    rematches = clashes = 0;
    for (let j = 0; j < H; j++) rematches += rematchCost(p.gap, H + j - order[j]);
    let c = 0;
    for (let t = 0; t < n; t++) {
      let a = 0;
      let b = 0;
      for (let w = 0; w < H; w++) {
        const x = cell[w * n + t];
        if (x >= C) a |= 1 << w;
        if (x % C) b |= 1 << w;
      }
      for (let j = 0; j < H; j++) {
        a |= (~(a >> order[j]) & 1) << (H + j);
        b |= (~(b >> order[j]) & 1) << (H + j);
      }
      times[t] = a;
      places[t] = b;
      c += streaks[a] * COST.streak[ft] + repeats[a] * COST.repeat[ft];
      // With one court (or one time) there's nothing to spread
      if (C > 1) c += streaks[b] * COST.streak[fc] + repeats[b] * COST.repeat[fc];
    }
    for (const [a, b] of apart) for (let w = 0; w < H; w++) if (opp[w * n + a] !== b && !(((times[a] ^ times[b]) >> w) & 1)) clashes += 2;
    return c + rematches * COST.rematch + clashes * COST.apart;
  };
  /** The counts, most important first */
  const counts = () => {
    const v = [rematches, clashes, 0, 0, 0, 0];
    const [t, c] = timeFirst ? [2, 3] : [3, 2];
    for (let i = 0; i < n; i++) {
      v[t] += streaks[times[i]];
      v[c] += streaks[places[i]];
      v[t + 2] += repeats[times[i]];
      v[c + 2] += repeats[places[i]];
    }
    return v;
  };
  const less = (a: number[], b: number[]) => {
    const i = a.findIndex((x, k) => x !== b[k]);
    return i >= 0 && a[i] < b[i];
  };

  let now = cost();
  let lowest = now;
  let best = { v: counts(), opp: opp.slice(), cell: cell.slice(), order: [...order] };
  const oldOpp = [new Int16Array(n), new Int16Array(n)];
  const oldCell = [new Int16Array(n), new Int16Array(n)];
  const row = (w: number, k: number, save: boolean) => {
    for (let t = 0; t < n; t++) {
      if (save) {
        oldOpp[k][t] = opp[w * n + t];
        oldCell[k][t] = cell[w * n + t];
      } else {
        opp[w * n + t] = oldOpp[k][t];
        cell[w * n + t] = oldCell[k][t];
      }
    }
  };
  for (let it = 0; it < moves; it++) {
    const temp = HOT * Math.pow(COLD / HOT, it / moves);
    const roll = r.next();
    const a = r.int(H);
    let b = a;
    let swapped: [number, number] | null = null;
    if (roll < 0.12) {
      // Two weeks of the second half trade places
      const c = r.int(H);
      if (a === c || held[a] >= 0 || held[c] >= 0) continue;
      swapped = [a, c];
      [order[a], order[c]] = [order[c], order[a]];
    } else if (roll < 0.45) {
      // Two weeks trade matchups: all of them, or just a set of teams that only play each other in both
      b = r.int(H);
      if (a === b) continue;
      const group = [r.int(n)];
      let ok = true;
      for (let j = 0; j < group.length; j++)
        for (const w of [a, b]) {
          const i = w * n + group[j];
          if (stuck[i]) ok = false;
          if (!group.includes(opp[i])) group.push(opp[i]);
        }
      const whole = roll < 0.2;
      if (whole) for (let t = 0; t < n; t++) if (stuck[a * n + t] || stuck[b * n + t]) ok = false;
      if (!ok) continue;
      row(a, 0, true);
      row(b, 1, true);
      for (const [w, mine, other] of [
        [a, 0, 1],
        [b, 1, 0],
      ]) {
        if (whole) {
          opp.set(oldOpp[other], w * n);
          cell.set(oldCell[other], w * n);
          continue;
        }
        const free = group.filter((t) => t < oldOpp[mine][t]).map((t) => oldCell[mine][t]);
        for (const t of group) {
          const o = oldOpp[other][t];
          opp[w * n + t] = o;
          if (t < o) cell[w * n + t] = cell[w * n + o] = free.splice(r.int(free.length), 1)[0];
        }
      }
    } else {
      // Two games of a week trade time and court
      const [i, j] = [a * n + r.int(n), a * n + r.int(n)];
      if (cell[i] === cell[j] || stuck[i] || stuck[j]) continue;
      row(a, 0, true);
      const [x, y] = [cell[i], cell[j]];
      cell[i] = cell[a * n + opp[i]] = y;
      cell[j] = cell[a * n + opp[j]] = x;
    }
    const c = cost();
    if (c > now && r.next() >= Math.exp((now - c) / temp)) {
      if (swapped) [order[swapped[0]], order[swapped[1]]] = [order[swapped[1]], order[swapped[0]]];
      else {
        row(a, 0, false);
        if (b !== a) row(b, 1, false);
      }
      continue;
    }
    now = c;
    // The cost only roughly follows the rule order: look closer at anything near the lowest
    if (c > lowest + 5) continue;
    lowest = Math.min(lowest, c);
    const v = counts();
    if (less(v, best.v)) best = { v, opp: opp.slice(), cell: cell.slice(), order: [...order] };
  }

  const L: Laid = { slot: new Int16Array(W * n), court: new Int16Array(W * n), home: new Int8Array(W * n), opp: new Int16Array(W * n) };
  for (let w = 0; w < H; w++)
    for (let t = 0; t < n; t++) {
      const i = w * n + t;
      const o = best.opp[i];
      const lock = p.locks.find((g) => g.week === w && (g.home === t || g.away === t));
      const home = lock ? lock.home === t : t < o === !!((t + o + w) % 2);
      const j = (H + best.order.indexOf(w)) * n + t;
      L.opp[i] = L.opp[j] = o;
      L.home[i] = +home;
      L.home[j] = +!home;
      const x = best.cell[i];
      L.slot[i] = Math.floor(x / C);
      L.court[i] = x % C;
      L.slot[j] = Math.floor((cells - 1 - x) / C);
      L.court[j] = (cells - 1 - x) % C;
    }
  return L;
}
