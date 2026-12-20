import { describe, expect, it } from "vitest";
import { roundRobin } from "./round-robin";

const teams = (n: number) => Array.from({ length: n }, (_, i) => `T${i + 1}`);
const key = (a: string, b: string) => [a, b].sort().join("|");

describe("roundRobin", () => {
  it("has every pair meet exactly once in a single round robin", () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12]) {
      const rounds = roundRobin(teams(n));
      expect(rounds).toHaveLength(n % 2 ? n : n - 1);
      const seen = new Map<string, number>();
      for (const r of rounds) for (const g of r.games) seen.set(key(g.home, g.away), (seen.get(key(g.home, g.away)) ?? 0) + 1);
      expect(seen.size).toBe((n * (n - 1)) / 2);
      expect([...seen.values()].every((c) => c === 1)).toBe(true);
    }
  });

  it("has every team play once a round, with one bye when the count is odd", () => {
    for (const n of [5, 7, 8]) {
      for (const r of roundRobin(teams(n))) {
        const playing = r.games.flatMap((g) => [g.home, g.away]);
        expect(new Set(playing).size).toBe(playing.length);
        expect(playing.length + (r.bye ? 1 : 0)).toBe(n);
        expect(!!r.bye).toBe(n % 2 === 1);
      }
    }
  });

  it("gives each team a bye exactly once per cycle", () => {
    const byes = roundRobin(teams(7)).map((r) => r.bye);
    expect(new Set(byes).size).toBe(7);
  });

  it("keeps home and away within one per team in a single round robin", () => {
    for (const n of [4, 6, 7, 8, 10]) {
      const home = new Map<string, number>();
      const away = new Map<string, number>();
      for (const r of roundRobin(teams(n))) {
        for (const g of r.games) {
          home.set(g.home, (home.get(g.home) ?? 0) + 1);
          away.set(g.away, (away.get(g.away) ?? 0) + 1);
        }
      }
      for (const t of teams(n)) expect(Math.abs((home.get(t) ?? 0) - (away.get(t) ?? 0))).toBeLessThanOrEqual(1);
    }
  });

  it("builds BVLA's double round robin: 8 teams, 14 weeks, even home and away, no back-to-back rematch", () => {
    const rounds = roundRobin(teams(8), { cycles: 2 });
    expect(rounds).toHaveLength(14);
    expect(rounds.every((r) => r.games.length === 4)).toBe(true);
    const home = new Map<string, number>();
    const meetings = new Map<string, number>();
    for (const r of rounds) {
      for (const g of r.games) {
        home.set(g.home, (home.get(g.home) ?? 0) + 1);
        meetings.set(key(g.home, g.away), (meetings.get(key(g.home, g.away)) ?? 0) + 1);
      }
    }
    expect([...home.values()].every((h) => h === 7)).toBe(true);
    expect([...meetings.values()].every((m) => m === 2)).toBe(true);
    for (let i = 1; i < rounds.length; i++) {
      const prev = new Set(rounds[i - 1].games.map((g) => key(g.home, g.away)));
      expect(rounds[i].games.some((g) => prev.has(key(g.home, g.away)))).toBe(false);
    }
  });

  it("never gives the same team byes in back-to-back rounds across cycles", () => {
    for (const n of [3, 5, 7, 9]) {
      const rounds = roundRobin(teams(n), { cycles: 3 });
      for (let i = 1; i < rounds.length; i++) expect(rounds[i].bye).not.toBe(rounds[i - 1].bye);
    }
  });

  it("numbers rounds from 1 and refuses bad input", () => {
    expect(roundRobin(teams(4), { cycles: 2 }).map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(roundRobin(["Solo"])).toEqual([]);
    expect(() => roundRobin(["A", "A"])).toThrow();
    expect(() => roundRobin(teams(4), { cycles: 0 })).toThrow();
  });
});
