/**
 * The schedule search for leagues with more teams than the courts and times hold, so some teams sit out every week
 * (10 teams on 2 courts × 2 times: 4 games, 2 byes a week). Called by season-solver.ts.
 *
 * Each round robin cycle is an order of every pairing; the season's games are those orders end to end, four (or however
 * many cells there are) to a week. So every pair meets once before any pair meets twice, even when a cycle ends in the
 * middle of a week (45 pairings ÷ 4 games). The one hard rule left to the search: no team twice in a week. It comes
 * first in the rule order, and a schedule that breaks it is never returned.
 */
import { annealByRule, type Rng } from "./anneal";
import type { Laid } from "./season-solver";

export interface PartialProblem {
  n: number;
  weeks: number;
  slots: number;
  courts: number;
  /** Games a week (≤ slots × courts) */
  games: number;
}

interface State {
  /** per cycle: an order of the pair ids */
  seq: Int16Array[];
  /** per week: a permutation of the cells; the week's k-th game plays in cell[k] */
  cell: Int16Array[];
  /** per week: 1 if the k-th game's first team is home */
  home: Uint8Array[];
}

export function solvePartialNights(
  p: PartialProblem,
  r: Rng,
  movesPerRule: number,
  judge: (L: Laid) => number[],
): { L: Laid; scores: number[] } | null {
  const { n, weeks: W, slots: S, courts: C, games: G } = p;
  const cells = S * C;
  const pairs: [number, number][] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) pairs.push([a, b]);
  const P = pairs.length;
  const cycles = Math.ceil((W * G) / P);

  const shuffle = (a: Int16Array) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = r.int(i + 1);
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  };
  const start: State = {
    seq: Array.from({ length: cycles }, () => shuffle(Int16Array.from({ length: P }, (_, i) => i))),
    cell: Array.from({ length: W }, () => shuffle(Int16Array.from({ length: cells }, (_, i) => i))),
    home: Array.from({ length: W }, () => Uint8Array.from({ length: G }, () => (r.next() < 0.5 ? 1 : 0))),
  };
  const clone = (s: State): State => ({
    seq: s.seq.map((x) => x.slice()),
    cell: s.cell.map((x) => x.slice()),
    home: s.home.map((x) => x.slice()),
  });

  const size = W * n;
  const L: Laid = { slot: new Int16Array(size), court: new Int16Array(size), home: new Int8Array(size), opp: new Int16Array(size) };
  const pairAt = (s: State, g: number) => pairs[s.seq[Math.floor(g / P)][g % P]];

  /** Lays the state out; returns how many games had a team already playing that week (those are left out). */
  const lay = (s: State): number => {
    L.slot.fill(-1);
    L.court.fill(-1);
    L.home.fill(-1);
    L.opp.fill(-1);
    let clashes = 0;
    for (let w = 0; w < W; w++) {
      for (let k = 0; k < G; k++) {
        const [a, b] = pairAt(s, w * G + k);
        if (L.slot[w * n + a] >= 0 || L.slot[w * n + b] >= 0) {
          clashes++;
          continue;
        }
        const cell = s.cell[w][k];
        const sl = Math.floor(cell / C);
        const co = cell % C;
        const aHome = s.home[w][k] === 1;
        for (const [t, o, h] of [
          [a, b, aHome],
          [b, a, !aHome],
        ] as const) {
          L.slot[w * n + t] = sl;
          L.court[w * n + t] = co;
          L.home[w * n + t] = h ? 1 : 0;
          L.opp[w * n + t] = o;
        }
      }
    }
    return clashes;
  };
  const score = (s: State) => {
    const clashes = lay(s);
    return [clashes, ...judge(L)];
  };

  /** Teams playing in week w, as a bit mask, leaving out the game at (cycle c, position skip). */
  const weekTeams = (s: State, w: number, c: number, skip: number): number => {
    let mask = 0;
    for (let k = 0; k < G; k++) {
      const g = w * G + k;
      if (Math.floor(g / P) === c && g % P === skip) continue;
      const [a, b] = pairAt(s, g);
      mask |= (1 << a) | (1 << b);
    }
    return mask;
  };
  /** Would the game at position `from` fit into the week of position `to` (in place of the game there)? */
  const fits = (s: State, c: number, from: number, to: number): boolean => {
    const w = Math.floor((c * P + to) / G);
    if (w >= W) return true; // past the end of the season
    const [a, b] = pairs[s.seq[c][from]];
    return !(weekTeams(s, w, c, to) & ((1 << a) | (1 << b)));
  };

  const move = (s: State): (() => void) | null => {
    const roll = r.next();
    if (roll < 0.55) {
      // Swap two games in a cycle's order, so they trade weeks (or one leaves the season for an unplayed one).
      // Look for a partner that keeps both weeks free of a team playing twice.
      const c = r.int(cycles);
      const q = s.seq[c];
      const i = r.int(P);
      let j = -1;
      for (let tries = 0; tries < 24 && j < 0; tries++) {
        const k = r.int(P);
        if (k !== i && fits(s, c, i, k) && fits(s, c, k, i)) j = k;
      }
      if (j < 0) return null;
      const x = q[i];
      q[i] = q[j];
      q[j] = x;
      return () => {
        q[j] = q[i];
        q[i] = x;
      };
    }
    const w = r.int(W);
    if (roll < 0.9) {
      const i = r.int(G);
      const j = r.int(cells);
      if (i === j) return null;
      const c = s.cell[w];
      const x = c[i];
      c[i] = c[j];
      c[j] = x;
      return () => {
        c[j] = c[i];
        c[i] = x;
      };
    }
    const k = r.int(G);
    s.home[w][k] ^= 1;
    return () => {
      s.home[w][k] ^= 1;
    };
  };

  const run = annealByRule({ start, clone, score, move, rng: r, movesPerRule });
  if (run.scores[0] > 0) return null;
  lay(run.state);
  return { L: { slot: L.slot.slice(), court: L.court.slice(), home: L.home.slice(), opp: L.opp.slice() }, scores: run.scores.slice(1) };
}
