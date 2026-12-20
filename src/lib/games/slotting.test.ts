import { describe, expect, it } from "vitest";
import { roundRobin } from "./round-robin";
import { emptyBalance, pairKey, placeNight, teamsKeptApart } from "./slotting";

const teams = Array.from({ length: 8 }, (_, i) => `T${i + 1}`);

describe("placeNight", () => {
  it("fills two slots on two courts with four games, each team once", () => {
    const [round] = roundRobin(teams);
    const { placements } = placeNight(round.games, { slots: 2, courts: 2 });
    expect(placements).toHaveLength(4);
    const cells = new Set(placements.map((p) => `${p.slot}/${p.court}`));
    expect(cells.size).toBe(4);
  });

  it("balances early and late games and courts over a BVLA season", () => {
    let balance = emptyBalance();
    for (const r of roundRobin(teams, { cycles: 2 })) balance = placeNight(r.games, { slots: 2, courts: 2 }, balance).balance;
    for (const t of teams) {
      const [early, late] = balance.slots[t];
      expect(early + late).toBe(14);
      expect(Math.abs(early - late)).toBeLessThanOrEqual(2);
      const [c1, c2] = balance.courts[t];
      expect(Math.abs(c1 - c2)).toBeLessThanOrEqual(2);
    }
  });

  it("keeps teams with conflicting players in different slots", () => {
    const apart = new Set([pairKey("T1", "T2"), pairKey("T3", "T4")]);
    for (const r of roundRobin(teams)) {
      const night = placeNight(r.games, { slots: 2, courts: 2 }, emptyBalance(), apart);
      const slotOf = new Map(night.placements.flatMap((p) => [[p.home, p.slot] as const, [p.away, p.slot] as const]));
      const playEachOther = (a: string, b: string) => r.games.some((g) => pairKey(g.home, g.away) === pairKey(a, b));
      if (!playEachOther("T1", "T2")) expect(slotOf.get("T1")).not.toBe(slotOf.get("T2"));
      if (!playEachOther("T3", "T4")) expect(slotOf.get("T3")).not.toBe(slotOf.get("T4"));
      expect(night.clashes).toEqual([]);
    }
  });

  it("reports a clash it can't avoid", () => {
    // One slot: everyone plays at the same time
    const games = [
      { home: "T1", away: "T3" },
      { home: "T2", away: "T4" },
    ];
    const night = placeNight(games, { slots: 1, courts: 2 }, emptyBalance(), new Set([pairKey("T1", "T2")]));
    expect(night.clashes).toEqual([{ slot: 0, teams: ["T1", "T2"] }]);
  });

  it("refuses a night with more games than slots × courts", () => {
    const [round] = roundRobin(teams);
    expect(() => placeNight(round.games, { slots: 1, courts: 2 })).toThrow(/don't fit/);
  });

  it("handles big nights within the search budget", () => {
    const many = Array.from({ length: 24 }, (_, i) => `T${i + 1}`);
    let balance = emptyBalance();
    for (const r of roundRobin(many).slice(0, 5)) {
      const night = placeNight(r.games, { slots: 3, courts: 4 }, balance);
      expect(night.placements).toHaveLength(12);
      balance = night.balance;
    }
  });
});

describe("teamsKeptApart", () => {
  it("turns player rules into team pairs and reports teammates", () => {
    const rosters = [
      { teamId: "Otters", playerIds: ["ava", "ben"] },
      { teamId: "Herons", playerIds: ["cal", "dee"] },
    ];
    const { apart, sameTeam } = teamsKeptApart(rosters, [
      ["ava", "cal"],
      ["ava", "ben"],
      ["ava", "zed"],
    ]);
    expect([...apart]).toEqual([pairKey("Otters", "Herons")]);
    expect(sameTeam).toEqual([{ players: ["ava", "ben"], teamId: "Otters" }]);
  });
});
