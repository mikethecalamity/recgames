/**
 * Builds a league's regular season: round robin pairings, one round per play date, each night placed into
 * time slots and courts with the balance rules in slotting.ts. Pure: the admin page saves the result with
 * one database function (save_schedule), then admins drag games to adjust and check-schedule.ts flags clashes.
 */
import { playDates } from "./dates";
import { roundRobin } from "./round-robin";
import { emptyBalance, placeNight, type ApartClash, type Balance } from "./slotting";

export interface ScheduleInput {
  teams: string[];
  /** 1 = single round robin, 2 = double */
  cycles: number;
  slots: number;
  courts: number;
  /** First night and blackout dates; without a start the games have no dates yet. */
  start?: string;
  blackouts?: string[];
  everyDays?: number;
  /** Team pairs that must not play at the same time (from teamsKeptApart) */
  apart?: Set<string>;
}

export interface ScheduledGame {
  /** 1-based round (week) */
  round: number;
  date: string | null;
  slot: number;
  court: number;
  home: string;
  away: string;
}

export interface ScheduleResult {
  games: ScheduledGame[];
  byes: { round: number; team: string }[];
  /** Teams kept apart that still had to play at the same time (including when they play each other) */
  clashes: (ApartClash & { round: number })[];
  balance: Balance;
}

export function buildSchedule(input: ScheduleInput): ScheduleResult {
  const rounds = roundRobin(input.teams, { cycles: input.cycles });
  const dates = input.start ? playDates(input.start, rounds.length, input.blackouts, input.everyDays) : [];
  const apart = input.apart ?? new Set<string>();
  let balance = emptyBalance();
  const games: ScheduledGame[] = [];
  const byes: ScheduleResult["byes"] = [];
  const clashes: ScheduleResult["clashes"] = [];

  for (const r of rounds) {
    const night = placeNight(r.games, { slots: input.slots, courts: input.courts }, balance, apart);
    balance = night.balance;
    const date = dates[r.number - 1] ?? null;
    for (const p of night.placements) {
      games.push({ round: r.number, date, slot: p.slot, court: p.court, home: p.home, away: p.away });
      // Two teams kept apart that play each other: unavoidable in a round robin, but worth flagging
      const key = p.home < p.away ? `${p.home}|${p.away}` : `${p.away}|${p.home}`;
      if (apart.has(key)) clashes.push({ round: r.number, slot: p.slot, teams: p.home < p.away ? [p.home, p.away] : [p.away, p.home] });
    }
    clashes.push(...night.clashes.map((c) => ({ ...c, round: r.number })));
    if (r.bye) byes.push({ round: r.number, team: r.bye });
  }
  return { games, byes, clashes, balance };
}
