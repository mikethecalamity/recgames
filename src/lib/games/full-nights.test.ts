import { describe, expect, it } from "vitest";
import { lexLess } from "./anneal";
import { exactCourts } from "./full-nights";
import { RULES, type Problem } from "./season-solver";

type Pair = [number, number];

// 8 teams, 2 times × 2 courts, 8 weeks of made-up games: small enough to try every court choice
const n = 8;
const W = 8;
const problem = (mirror: boolean) =>
  ({ n, weeks: W, slots: 2, courts: 2, mirror, layouts: [], locks: [], rules: [...RULES] }) as unknown as Problem;

/** Random games: each week, teams in a shuffled order, the first four early and the rest late. */
function season(seed: number, mirror: boolean): { pattern: Int8Array; games: Pair[][] } {
  let x = seed;
  const rand = (k: number) => ((x = (x * 1103515245 + 12345) % 2147483648), x % k);
  const pattern = new Int8Array(W * n);
  const games: Pair[][] = [];
  for (let w = 0; w < W; w++) {
    const order = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = rand(i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    // A mirrored final week replays week 1's games at the other time
    if (mirror && w === W - 1) {
      games.push(games[0]);
      for (let t = 0; t < n; t++) pattern[w * n + t] = 1 - pattern[t];
      continue;
    }
    order.forEach((t, i) => (pattern[w * n + t] = i < 4 ? 0 : 1));
    games.push([0, 2, 4, 6].map((i) => [order[i], order[i + 1]]));
  }
  return { pattern, games };
}

/** [split excess, streaks, back-to-backs], the way the judge counts courts. */
function score(games: Pair[][], courts: number[][]): number[] {
  const seq = Array.from({ length: n }, () => new Array<number>(W));
  games.forEach((week, w) => week.forEach(([a, b], i) => (seq[a][w] = seq[b][w] = courts[w][i])));
  let split = 0;
  let streaks = 0;
  let b2b = 0;
  for (const s of seq) {
    const early = s.filter((c) => c === 0).length;
    split += Math.max(0, early - W / 2) + Math.max(0, W - early - W / 2);
    for (let w = 1; w < W; w++)
      if (s[w] === s[w - 1]) {
        b2b++;
        if (w >= 2 && s[w] === s[w - 2]) streaks++;
      }
  }
  return [split, streaks, b2b];
}

/** The best score over every way to put each time's two games on the two courts. */
function bruteForce(pattern: Int8Array, games: Pair[][], mirror: boolean): number[] {
  let best = [Infinity];
  for (let bits = 0; bits < 1 << (2 * W); bits++) {
    const courts = games.map((week, w) =>
      week.map(([a], i) => {
        // Per week, one bit per time: which of its two games takes court 1
        if (mirror && w === W - 1) return 1 - courtOf(bits, 0, games[0][i][0], pattern, games[0], i);
        return courtOf(bits, w, a, pattern, week, i);
      }),
    );
    const s = score(games, courts);
    if (lexLess(s, best)) best = s;
  }
  return best;
}
function courtOf(bits: number, w: number, a: number, pattern: Int8Array, week: Pair[], i: number): number {
  const slot = pattern[w * n + a];
  const first = week.findIndex(([x]) => pattern[w * n + x] === slot) === i;
  return ((bits >> (2 * w + slot)) & 1) ^ (first ? 0 : 1);
}

describe("exactCourts", () => {
  for (const mirror of [false, true])
    for (const seed of [1, 2, 3, 4])
      it(`finds the best courts (${mirror ? "mirrored final week" : "free weeks"}, case ${seed})`, () => {
        const { pattern, games } = season(seed, mirror);
        const out = exactCourts(problem(mirror), -1, pattern, games);
        const best = bruteForce(pattern, games, mirror);
        // No even court split at all: left to the search in courtsAndHome
        if (best[0] > 0) return expect(out).toBeNull();
        expect(out).not.toBeNull();
        expect(out!.proven).toBe(true);
        const courts = out!.courts.map((x) => [...x]);
        // Each time's two games are on different courts, and a mirrored final week swaps week 1's courts
        courts.forEach((c, w) => {
          for (const s of [0, 1]) expect(c.filter((_, i) => pattern[w * n + games[w][i][0]] === s).sort()).toEqual([0, 1]);
        });
        if (mirror) expect(courts[W - 1]).toEqual(courts[0].map((c) => 1 - c));
        expect(score(games, courts)).toEqual(best);
      });
});
