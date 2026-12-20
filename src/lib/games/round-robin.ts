/**
 * Round robin pairings (circle method). Pure: no dates, courts or times, just who plays whom each round.
 *
 * - Odd team counts get one bye per round.
 * - `cycles: 2` is a double round robin: the second cycle repeats the first with home and away swapped,
 *   rotated if needed so the same two teams never meet in back-to-back rounds.
 * - Home and away are balanced: within one cycle each team's home count is within one of its away count;
 *   over a double round robin they are exactly even.
 */

export interface Pairing {
  home: string;
  away: string;
}

export interface RoundRobinRound {
  /** 1-based */
  number: number;
  games: Pairing[];
  /** The team sitting out (odd team counts only) */
  bye: string | null;
}

export interface RoundRobinOptions {
  /** 1 = single round robin, 2 = double, and so on. Default 1. */
  cycles?: number;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * One cycle of the circle method: n - 1 rounds for n teams (n rounds when odd, each with one bye).
 *
 * Home and away: the fixed team alternates (home in even rounds); in every other game the team on the
 * left half of the circle is home. As teams rotate through both halves, each ends a cycle within one game
 * of even (exactly even when the count is odd).
 */
function circle(teams: string[]): { games: Pairing[]; bye: string | null }[] {
  const list: (string | null)[] = teams.length % 2 ? [...teams, null] : [...teams];
  const n = list.length;
  const rounds: { games: Pairing[]; bye: string | null }[] = [];
  let ring = list.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const order = [list[0], ...ring];
    const games: Pairing[] = [];
    let bye: string | null = null;
    for (let i = 0; i < n / 2; i++) {
      const a = order[i];
      const b = order[n - 1 - i];
      if (a === null) bye = b;
      else if (b === null) bye = a;
      else games.push(i > 0 || r % 2 === 0 ? { home: a, away: b } : { home: b, away: a });
    }
    rounds.push({ games, bye });
    // Rotate everyone but the first team one place clockwise
    ring = [ring[ring.length - 1], ...ring.slice(0, -1)];
  }
  return rounds;
}

const sharesPair = (x: Pairing[], y: Pairing[]) => {
  const keys = new Set(x.map((g) => pairKey(g.home, g.away)));
  return y.some((g) => keys.has(pairKey(g.home, g.away)));
};

export function roundRobin(teams: string[], options: RoundRobinOptions = {}): RoundRobinRound[] {
  const cycles = options.cycles ?? 1;
  if (new Set(teams).size !== teams.length) throw new Error("Each team can only be listed once.");
  if (!Number.isInteger(cycles) || cycles < 1) throw new Error("Cycles must be a whole number, 1 or more.");
  if (teams.length < 2) return [];

  const base = circle(teams);
  const firstGames = base.map((r) => r.games);
  const byes = base.map((r) => r.bye);

  const out: RoundRobinRound[] = [];
  for (let c = 0; c < cycles; c++) {
    const flipped = c % 2 === 1;
    let games = firstGames.map((round) => round.map((g) => (flipped ? { home: g.away, away: g.home } : g)));
    let cycleByes = byes;
    // Start this cycle on a round that shares no matchup (and no bye) with the round just played
    const prev = out[out.length - 1];
    if (prev) {
      const k = games.findIndex((round, i) => !sharesPair(prev.games, round) && (prev.bye === null || prev.bye !== byes[i]));
      if (k > 0) {
        games = [...games.slice(k), ...games.slice(0, k)];
        cycleByes = [...byes.slice(k), ...byes.slice(0, k)];
      }
    }
    games.forEach((round, i) => out.push({ number: out.length + 1, games: round, bye: cycleByes[i] }));
  }
  return out;
}
