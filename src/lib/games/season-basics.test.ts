import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, generate, reportOf, type Game, type Setup } from "./season-build";
import { pairKey } from "./slotting";

/**
 * Whole seasons through the page's Generate, smallest first, whatever the solver does inside. The matchups and `must`
 * are asserted. `aim` is only printed (--silent=false --reporter=verbose) beside what we got when it's missed; move it into `must` once it's always reached.
 */
interface Quality {
  /** Most a team's count at one time (or court, or at home) may be from an even share */
  time: number;
  court: number;
  home: number;
  /** Teams with the same time (or court) three weeks running */
  timeStreaks: number;
  courtStreaks: number;
}
interface Case {
  teams: number;
  weeks: number;
  times: number;
  courts: number;
  /** How many pairs meet how many times, worked out by hand */
  pairs: Record<number, number>;
  must: Partial<Quality>;
  aim?: Partial<Quality>;
}
// 4 teams: one team always gets the same spot in all 3 weeks of a round robin. Every way of placing the 3 weeks does that.
const small = { timeStreaks: 1, home: 0.5 };
const smallCourts = { courtStreaks: 1, home: 0.5 };
const even = { time: 0, court: 0, home: 0, timeStreaks: 0 };
const CASES: Case[] = [
  { teams: 4, weeks: 3, times: 2, courts: 1, pairs: { 1: 6 }, must: small },
  { teams: 4, weeks: 6, times: 2, courts: 1, pairs: { 2: 6 }, must: { ...small, time: 0, home: 0 } },
  { teams: 4, weeks: 5, times: 2, courts: 1, pairs: { 1: 2, 2: 4 }, must: { ...small, time: 0.5 } },
  { teams: 4, weeks: 3, times: 1, courts: 2, pairs: { 1: 6 }, must: smallCourts },
  { teams: 4, weeks: 6, times: 1, courts: 2, pairs: { 2: 6 }, must: { ...smallCourts, court: 0, home: 0 } },
  { teams: 4, weeks: 5, times: 1, courts: 2, pairs: { 1: 2, 2: 4 }, must: { ...smallCourts, court: 0.5 } },
  {
    teams: 8,
    weeks: 7,
    times: 2,
    courts: 2,
    pairs: { 1: 28 },
    must: { time: 0.5, court: 0.5, home: 0.5, timeStreaks: 0 },
    aim: { courtStreaks: 0 },
  },
  { teams: 8, weeks: 14, times: 2, courts: 2, pairs: { 2: 28 }, must: even, aim: { courtStreaks: 0 } },
  { teams: 8, weeks: 12, times: 2, courts: 2, pairs: { 1: 8, 2: 20 }, must: even, aim: { courtStreaks: 0 } },
  // 10 teams, 8 play each night
  {
    teams: 10,
    weeks: 14,
    times: 2,
    courts: 2,
    pairs: { 1: 34, 2: 11 },
    must: { time: 1, court: 1, home: 1 },
    aim: { time: 0.5, court: 0.5, timeStreaks: 0, courtStreaks: 0 },
  },
  {
    teams: 10,
    weeks: 12,
    times: 2,
    courts: 2,
    pairs: { 1: 42, 2: 3 },
    must: { time: 1, court: 1, home: 1 },
    aim: { time: 0.5, court: 0.5, timeStreaks: 0, courtStreaks: 0 },
  },
];

const season = (c: Case): Setup => ({
  teams: Array.from({ length: c.teams }, (_, i) => ({ id: `t${i + 1}`, name: `Team ${i + 1}`, division: null })),
  hasDivisions: false,
  nights: Array.from({ length: c.weeks }, (_, i) => ({
    dayId: `d${i}`,
    date: new Date(Date.UTC(2027, 0, 5 + 7 * i)).toISOString().slice(0, 10),
    slots: ["18:30", "20:00"].slice(0, c.times).map((time) => ({ id: time, time })),
    places: ["c1", "c2"].slice(0, c.courts).map((k) => ({ key: k, courtId: k, label: k })),
  })),
  apart: [],
  requests: [],
});

describe("basic seasons", () => {
  for (const c of CASES) {
    const name = `${c.teams} teams, ${c.weeks} weeks, ${c.times} time${c.times > 1 ? "s" : ""}, ${c.courts} court${c.courts > 1 ? "s" : ""}`;
    it(
      name,
      () => {
        const setup = season(c);
        let games: Game[] = [];
        generate(setup, DEFAULT_SETTINGS, [], "low", (g) => (games = g ?? games));

        // Every spot used once, and nobody plays twice in a night
        const perNight = Math.min(c.teams / 2, c.times * c.courts);
        expect(new Set(games.map((g) => `${g.night}|${g.slot}|${g.place}`)).size).toBe(perNight * c.weeks);
        expect(games).toHaveLength(perNight * c.weeks);
        const teamNights = games.flatMap((g) => [`${g.night}|${g.home}`, `${g.night}|${g.away}`]);
        expect(new Set(teamNights).size).toBe(teamNights.length);

        // Everyone plays everyone, plus the right number of extra games, shared evenly
        const count = (list: Game[]) => {
          const met = new Map<string, number>();
          for (const g of list) met.set(pairKey(g.home, g.away), (met.get(pairKey(g.home, g.away)) ?? 0) + 1);
          return met;
        };
        const times: Record<number, number> = {};
        for (const n of count(games).values()) times[n] = (times[n] ?? 0) + 1;
        expect(times).toEqual(c.pairs);
        const report = reportOf(setup, games);
        const played = report.map((r) => r.played);
        expect(Math.max(...played) - Math.min(...played)).toBeLessThanOrEqual(1);
        if (perNight === c.teams / 2) {
          // Everyone meets everyone before anyone meets twice
          const first = count(games.filter((g) => Number(g.night.slice(1)) < c.teams - 1));
          expect(first.size).toBe((c.teams * (c.teams - 1)) / 2);
        }

        const off = (counts: number[], total: number) => Math.max(...counts.map((n) => Math.abs(n - total / counts.length)));
        const got: Quality = {
          time: Math.max(...report.map((r) => off(r.slots, r.played))),
          court: Math.max(...report.map((r) => off(r.courts, r.played))),
          home: Math.max(...report.map((r) => off([r.home, r.played - r.home], r.played))),
          timeStreaks: report.filter((r) => r.timeLongest > 2).length,
          courtStreaks: report.filter((r) => r.courtLongest > 2).length,
        };
        for (const [k, most] of Object.entries(c.must)) expect(got[k as keyof Quality], k).toBeLessThanOrEqual(most);
        const missed = Object.entries(c.aim ?? {}).filter(([k, most]) => got[k as keyof Quality] > most);
        if (missed.length) console.info(`${name}: ${missed.map(([k, most]) => `${k} ${got[k as keyof Quality]}, aim ${most}`).join("; ")}`);
      },
      30_000,
    );
  }
});
