/**
 * Rule-by-rule simulated annealing, shared by the schedule searches. Pure.
 *
 * Rules are worked on in order. While rule k is worked on, the search may give up ground on rules before it only at a
 * steep price (`lock` per unit), so it can pass through a worse schedule on its way to a better one; the schedule it
 * keeps never gives up anything on an earlier rule (compared strictly in rule order).
 */

export interface Rng {
  next: () => number;
  int: (n: number) => number;
}

export interface AnnealOptions<S> {
  start: S;
  clone: (s: S) => S;
  /** The rule counts for a state, in rule order (lower is better) */
  score: (s: S) => number[];
  /** Changes the state and returns how to undo it, or null if there was nothing to do */
  move: (s: S) => (() => void) | null;
  rng: Rng;
  movesPerRule: number;
  lock?: number;
  t0?: number;
  t1?: number;
}

export function lexLess(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

export function annealByRule<S>(o: AnnealOptions<S>): { state: S; scores: number[] } {
  const lock = o.lock ?? 6;
  const t0 = o.t0 ?? 2;
  const t1 = o.t1 ?? 0.05;
  let best = o.score(o.start);
  let bestState = o.clone(o.start);
  const locked: number[] = [];
  for (let k = 0; k < best.length; k++) {
    const state = o.clone(bestState);
    const cost = (v: number[]) => {
      let pen = 0;
      for (let j = 0; j < k; j++) if (v[j] > locked[j]) pen += v[j] - locked[j];
      return lock * pen + v[k];
    };
    let cur = cost(o.score(state));
    if (best[k] > 0) {
      for (let it = 0; it < o.movesPerRule; it++) {
        const temp = t0 * Math.pow(t1 / t0, it / o.movesPerRule);
        const undo = o.move(state);
        if (!undo) continue;
        const v = o.score(state);
        const c = cost(v);
        if (c <= cur || o.rng.next() < Math.exp((cur - c) / temp)) {
          cur = c;
          if (lexLess(v, best)) {
            best = v;
            bestState = o.clone(state);
          }
        } else undo();
      }
    }
    locked.push(best[k]);
  }
  return { state: bestState, scores: best };
}
