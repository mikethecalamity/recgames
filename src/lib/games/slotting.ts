/**
 * Placing one night's games into time slots and courts, balanced over the season:
 * - each team plays early and late (every slot) about equally,
 * - each team plays on every court about equally,
 * - teams that must be kept apart (player conflict rules) never play in the same slot when it can be avoided.
 *
 * Pure. The balance carries from night to night, so call placeNight in round order.
 */
import type { Pairing } from "./round-robin";

export interface Placement extends Pairing {
  /** 0-based time slot (0 = earliest) */
  slot: number;
  /** 0-based court */
  court: number;
}

/** How often each team has played in each slot and on each court so far. */
export interface Balance {
  slots: Record<string, number[]>;
  courts: Record<string, number[]>;
}

export interface NightShape {
  slots: number;
  courts: number;
}

export const emptyBalance = (): Balance => ({ slots: {}, courts: {} });

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** A clash the night couldn't avoid: two teams kept apart are playing at the same time. */
export interface ApartClash {
  slot: number;
  teams: [string, string];
}

export interface NightResult {
  placements: Placement[];
  balance: Balance;
  clashes: ApartClash[];
}

/** Cost of a clash between teams kept apart; large so it always outweighs balance. */
const CLASH = 1_000;
/** Search budget per night; past it the best placement found so far is used. */
const NODE_LIMIT = 200_000;

const count = (table: Record<string, number[]>, team: string, i: number) => table[team]?.[i] ?? 0;

/** Adding one more game in cell i for a team that has played there `c` times raises Σc² by 2c + 1. */
const stepCost = (table: Record<string, number[]>, game: Pairing, i: number) =>
  2 * count(table, game.home, i) + 1 + 2 * count(table, game.away, i) + 1;

function teamsApartInSlot(game: Pairing, others: Pairing[], apart: Set<string>): [string, string][] {
  const hits: [string, string][] = [];
  for (const o of others) {
    for (const a of [game.home, game.away]) {
      for (const b of [o.home, o.away]) {
        if (apart.has(pairKey(a, b))) hits.push(a < b ? [a, b] : [b, a]);
      }
    }
  }
  return hits;
}

/** Splits the night's games into slots (no more than `courts` in each), cheapest total first. */
function chooseSlots(games: Pairing[], shape: NightShape, balance: Balance, apart: Set<string>): number[] {
  const n = games.length;
  const cost = games.map((g) => Array.from({ length: shape.slots }, (_, s) => stepCost(balance.slots, g, s)));
  const minRest: number[] = new Array(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i--) minRest[i] = minRest[i + 1] + Math.min(...cost[i]);

  let best: number[] | null = null;
  let bestCost = Infinity;
  const pick: number[] = new Array(n).fill(-1);
  const inSlot: Pairing[][] = Array.from({ length: shape.slots }, () => []);
  let nodes = 0;

  const search = (i: number, sofar: number) => {
    if (sofar + minRest[i] >= bestCost) return;
    if (i === n) {
      best = [...pick];
      bestCost = sofar;
      return;
    }
    if (++nodes > NODE_LIMIT && best) return;
    // Cheapest slots first, so a good answer is found early
    const order = [...cost[i].keys()].sort((a, b) => cost[i][a] - cost[i][b] || a - b);
    for (const s of order) {
      if (inSlot[s].length >= shape.courts) continue;
      const extra = cost[i][s] + CLASH * teamsApartInSlot(games[i], inSlot[s], apart).length;
      pick[i] = s;
      inSlot[s].push(games[i]);
      search(i + 1, sofar + extra);
      inSlot[s].pop();
    }
    pick[i] = -1;
  };
  search(0, 0);
  if (!best) throw new Error("Couldn't place the night's games.");
  return best;
}

function permutations(k: number, of: number): number[][] {
  const out: number[][] = [];
  const used = new Array(of).fill(false);
  const cur: number[] = [];
  const go = () => {
    if (cur.length === k) return void out.push([...cur]);
    for (let c = 0; c < of; c++) {
      if (used[c]) continue;
      used[c] = true;
      cur.push(c);
      go();
      cur.pop();
      used[c] = false;
    }
  };
  go();
  return out;
}

/** Courts for the games in one slot: the arrangement that spreads each team over the courts most evenly. */
function chooseCourts(games: Pairing[], courts: number, balance: Balance): number[] {
  if (courts > 7) {
    // Too many arrangements to try them all: greedy, cheapest free court for each game
    const free = new Set(Array.from({ length: courts }, (_, c) => c));
    return games.map((g) => {
      const c = [...free].sort((a, b) => stepCost(balance.courts, g, a) - stepCost(balance.courts, g, b) || a - b)[0];
      free.delete(c);
      return c;
    });
  }
  let best: number[] = [];
  let bestCost = Infinity;
  for (const perm of permutations(games.length, courts)) {
    const c = perm.reduce((sum, court, i) => sum + stepCost(balance.courts, games[i], court), 0);
    if (c < bestCost) {
      best = perm;
      bestCost = c;
    }
  }
  return best;
}

function bump(table: Record<string, number[]>, team: string, i: number, size: number): Record<string, number[]> {
  const row = table[team] ? [...table[team]] : [];
  while (row.length < size) row.push(0);
  row[i] += 1;
  return { ...table, [team]: row };
}

export function placeNight(
  games: Pairing[],
  shape: NightShape,
  balance: Balance = emptyBalance(),
  apart: Set<string> = new Set(),
): NightResult {
  if (shape.slots < 1 || shape.courts < 1) throw new Error("A night needs at least one time slot and one court.");
  if (games.length > shape.slots * shape.courts) {
    throw new Error(
      `${games.length} games don't fit in ${shape.slots} time slot${shape.slots === 1 ? "" : "s"} on ${shape.courts} court${shape.courts === 1 ? "" : "s"}.`,
    );
  }
  const slotOf = chooseSlots(games, shape, balance, apart);
  const placements: Placement[] = [];
  const clashes: ApartClash[] = [];
  let next = balance;
  for (let s = 0; s < shape.slots; s++) {
    const idx = games.map((_, i) => i).filter((i) => slotOf[i] === s);
    const inSlot = idx.map((i) => games[i]);
    const courts = chooseCourts(inSlot, shape.courts, balance);
    inSlot.forEach((g, j) => placements.push({ ...g, slot: s, court: courts[j] }));
    inSlot.forEach((g, j) => clashes.push(...teamsApartInSlot(g, inSlot.slice(j + 1), apart).map((teams) => ({ slot: s, teams }))));
  }
  for (const p of placements) {
    for (const t of [p.home, p.away]) {
      next = { slots: bump(next.slots, t, p.slot, shape.slots), courts: bump(next.courts, t, p.court, shape.courts) };
    }
  }
  placements.sort((a, b) => a.slot - b.slot || a.court - b.court);
  return { placements, balance: next, clashes };
}

/**
 * Turns "these players can never play at the same time" rules into teams to keep apart, using the
 * season's rosters. Players on the same team always play at the same time, so those rules are reported
 * instead of applied.
 */
export function teamsKeptApart(
  rosters: { teamId: string; playerIds: string[] }[],
  conflicts: [string, string][],
): { apart: Set<string>; sameTeam: { players: [string, string]; teamId: string }[] } {
  const teamOf = new Map<string, string>();
  for (const r of rosters) for (const p of r.playerIds) teamOf.set(p, r.teamId);
  const apart = new Set<string>();
  const sameTeam: { players: [string, string]; teamId: string }[] = [];
  for (const [a, b] of conflicts) {
    const ta = teamOf.get(a);
    const tb = teamOf.get(b);
    if (!ta || !tb) continue; // one of them isn't playing this season
    if (ta === tb) sameTeam.push({ players: [a, b], teamId: ta });
    else apart.add(pairKey(ta, tb));
  }
  return { apart, sameTeam };
}
