/**
 * Matchups for the nights a season has left, once it's under way. Pure.
 *
 * Night by night, the games to play are the ones whose teams have met least and longest ago; with `ranks` (Swiss) also
 * the closest in the standings. Counting the games already played is what the round-robin search can't always do: they
 * may hold rematches, makeup games or half-filled nights.
 */
import type { Rng } from "./anneal";
import { pairKey } from "./slotting";

export interface Meeting {
  night: number;
  home: string;
  away: string;
}

/** Per meeting so far. Far above any difference in rank, so nobody meets again while someone is still unplayed. */
const MET = 1e4;
/** Meeting again within this many nights, worse than one meeting more */
const SOON = 2;
const RESTARTS = 8;

/** Not until every division has played itself, unless nobody else is left to play */
const EARLY = 50 * MET;
/** A pair the settings don't allow at all: both sit out instead */
const NEVER = 1e8;

/** Which teams may meet, in a season with divisions. */
export interface Pairing {
  of: Map<string, string | null>;
  /** Own division only, the other divisions only, or its own division first */
  only: "own" | "other" | "first";
}

export function matchupsLeft(p: {
  teams: string[];
  /** Nights to fill, in order: how many more games each takes, and its calendar week */
  nights: { night: number; room: number; week: string }[];
  /** Every game that stays, before or after (with its calendar week) */
  kept: (Meeting & { week: string })[];
  /** Most times a pair may meet; null = fill the nights */
  meetings: number | null;
  /** Most games a week per team */
  perWeek: number | null;
  /** Each team's place in the standings, for Swiss */
  ranks: Map<string, number> | null;
  pairing?: Pairing;
  rng: Rng;
}): { games: Meeting[]; cost: number } {
  const { teams, rng, ranks, pairing } = p;
  const cross = (a: string, b: string) => pairing!.of.get(a) !== pairing!.of.get(b);
  const banned = (a: string, b: string) => !!pairing && pairing.only !== "first" && cross(a, b) === (pairing.only === "own");
  const own =
    pairing?.only === "first" ? teams.flatMap((a, i) => teams.slice(i + 1).flatMap((b) => (cross(a, b) ? [] : [pairKey(a, b)]))) : [];
  const all = [...p.kept];
  const out: Meeting[] = [];
  let total = 0;
  for (const { night, room, week } of p.nights) {
    const count = (t: string, of: Meeting[]) => of.filter((g) => g.home === t || g.away === t).length;
    const thisWeek = all.filter((g) => g.week === week);
    const free = teams.filter((t) => !all.some((g) => g.night === night && (g.home === t || g.away === t)));
    const open = p.perWeek === null ? free : free.filter((t) => count(t, thisWeek) < p.perWeek!);
    const k = Math.min(room, Math.floor(open.length / 2));
    if (k < 1) continue;
    const met = new Map<string, number[]>();
    for (const g of all) met.set(pairKey(g.home, g.away), [...(met.get(pairKey(g.home, g.away)) ?? []), g.night]);
    const early = own.some((k) => !met.has(k));
    const pair = (a: string, b: string) => {
      const before = met.get(pairKey(a, b)) ?? [];
      const spent = p.meetings !== null && before.length >= p.meetings;
      const soon = before.some((n) => Math.abs(n - night) <= SOON);
      return (
        (spent ? NEVER : 0) +
        (soon ? 5 * MET : 0) +
        before.length * MET +
        (ranks ? 10 * (ranks.get(a)! - ranks.get(b)!) ** 2 : 0) +
        (early && cross(a, b) ? EARLY : 0)
      );
    };
    // Teams with fewer games than others are the last to sit out
    const games = new Map(open.map((t) => [t, count(t, all)]));
    const most = Math.max(...games.values());
    const sit = new Map(
      open.map((t) => [
        t,
        20 * MET * (most - games.get(t)!) +
          (all.some((g) => g.night === night - 1) && !all.some((g) => g.night === night - 1 && (g.home === t || g.away === t)) ? MET : 0),
      ]),
    );
    const costs = new Map(
      open.map((a) => [a, new Map(open.map((b) => [b, a === b ? 0 : banned(a, b) ? NEVER + sit.get(a)! + sit.get(b)! : pair(a, b)]))]),
    );
    const cost = (list: string[]) => {
      let c = 0;
      for (let i = 0; i < 2 * k; i += 2) c += costs.get(list[i])!.get(list[i + 1])!;
      for (let i = 2 * k; i < list.length; i++) c += sit.get(list[i])!;
      return c;
    };
    // Seats 0 and 1 play, 2 and 3, and so on; the rest sit out. Swap seats while it helps, from several starts.
    let best: string[] = open;
    let lowest = Infinity;
    for (let s = 0; s < RESTARTS && lowest > 0; s++) {
      const list = [...open];
      for (let i = list.length - 1; i > 0; i--) {
        const j = rng.int(i + 1);
        [list[i], list[j]] = [list[j], list[i]];
      }
      let cur = cost(list);
      for (let better = true; better; ) {
        better = false;
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            [list[i], list[j]] = [list[j], list[i]];
            const c = cost(list);
            if (c < cur) {
              cur = c;
              better = true;
            } else [list[i], list[j]] = [list[j], list[i]];
          }
      }
      if (cur < lowest) {
        lowest = cur;
        best = list;
      }
    }
    for (let i = 0; i < 2 * k; i += 2) {
      const [a, b] = [best[i], best[i + 1]];
      if (banned(a, b)) continue;
      if (p.meetings !== null && (met.get(pairKey(a, b))?.length ?? 0) >= p.meetings) continue;
      total += costs.get(a)!.get(b)!;
      // Home goes to the team with fewer home games, then to the one that was away when they last met
      const homes = (t: string) => all.filter((g) => g.home === t).length - all.filter((g) => g.away === t).length;
      const last = all.filter((g) => pairKey(g.home, g.away) === pairKey(a, b)).at(-1);
      const aHome = homes(a) - homes(b) || Number(last?.home === a) - Number(last?.home === b);
      const game = { night, week, ...(aHome <= 0 ? { home: a, away: b } : { home: b, away: a }) };
      all.push(game);
      out.push({ night, home: game.home, away: game.away });
    }
  }
  return { games: out, cost: total };
}
