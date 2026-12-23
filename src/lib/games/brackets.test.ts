import { describe, expect, it } from "vitest";
import {
  champions,
  buildBrackets,
  describeSource,
  feedsOf,
  resolveBrackets,
  gameName,
  roundName,
  secondFinal,
  seedOrder,
  type BracketDef,
  type BracketMatch,
  type MatchOutcome,
} from "./brackets";

const seeds = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "seed" as const, seed: from + i }));
const def = (over: Partial<BracketDef>): BracketDef => ({
  key: "finals",
  name: "Finals",
  kind: "single",
  entrants: seeds(1, 8),
  bestOf: 3,
  ...over,
});
const teams = Array.from({ length: 16 }, (_, i) => `T${i + 1}`);

/** Plays every bracket out, the better (lower) seed always winning. */
function playOut(
  matches: BracketMatch[],
  seeded: string[],
  pick: (a: string, b: string) => string = (a, b) => (seeded.indexOf(a) < seeded.indexOf(b) ? a : b),
) {
  const results = new Map<string, MatchOutcome>();
  for (let progress = true; progress; ) {
    progress = false;
    const state = resolveBrackets(matches, seeded, results);
    for (const m of matches) {
      const s = state.get(m.key)!;
      if (results.has(m.key) || !s.home || !s.away || !s.needed) continue;
      const winner = pick(s.home, s.away);
      results.set(m.key, { winner, loser: winner === s.home ? s.away : s.home });
      progress = true;
    }
  }
  return results;
}

describe("seedOrder", () => {
  it("puts the top seeds furthest apart", () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

describe("single elimination", () => {
  it("builds 8 teams as 4 + 2 + 1 with best of 3", () => {
    const ms = buildBrackets([def({})]);
    expect(ms).toHaveLength(7);
    expect(ms.every((m) => m.format.kind === "best_of" && m.format.sets === 3)).toBe(true);
    const r1 = ms.filter((m) => m.round === 1);
    expect(r1.map((m) => [m.home, m.away].map((s) => (s.kind === "seed" ? s.seed : 0)))).toEqual([
      [1, 8],
      [4, 5],
      [2, 7],
      [3, 6],
    ]);
    const results = playOut(ms, teams.slice(0, 8));
    expect(results.get("finals:W3-1")).toEqual({ winner: "T1", loser: "T2" });
  });

  it("gives the top seeds byes when the count isn't a power of two", () => {
    const ms = buildBrackets([def({ entrants: seeds(1, 6) })]);
    expect(ms).toHaveLength(5);
    // Seeds 1 and 2 skip round 1 and wait in the semifinals
    const semis = ms.filter((m) => m.round === 2);
    expect(semis.map((m) => m.home)).toEqual([
      { kind: "seed", seed: 1 },
      { kind: "seed", seed: 2 },
    ]);
    expect(roundName(semis[0], ms)).toBe("Semifinal");
    expect(describeSource(semis[0].away, ms)).toBe("Winner of Quarterfinal 1");
    expect(playOut(ms, teams.slice(0, 6)).get(ms[ms.length - 1].key)?.winner).toBe("T1");
  });

  it("adds a third-place match", () => {
    const ms = buildBrackets([def({ entrants: seeds(1, 4), thirdPlace: true })]);
    const third = ms.find((m) => m.key === "finals:3RD")!;
    expect(third.home).toEqual({ kind: "loser", match: "finals:W1-1" });
    expect(roundName(third, ms)).toBe("Third place");
    expect(playOut(ms, teams.slice(0, 4)).get("finals:3RD")).toEqual({ winner: "T3", loser: "T4" });
  });
});

describe("champions", () => {
  const win = (winner: string, homeWon = true) => ({ winner, homeWon });
  it("is the winner of the top seed's bracket, not the Toilet Bowl's", () => {
    const ms = buildBrackets([
      def({ key: "toilet-bowl", name: "Toilet Bowl", kind: "double", grandFinalReset: true, entrants: seeds(4, 8) }),
      def({ entrants: [...seeds(1, 3), { kind: "championOf", bracket: "toilet-bowl", viaReset: true }] }),
    ]);
    const results = new Map([["toilet-bowl:F2", win("T5")]]);
    expect(champions(ms, results)).toEqual([]);
    expect(champions(ms, results.set("finals:W2-1", win("T2", false)))).toEqual(["T2"]);
  });
  it("waits for the second final when the unbeaten team loses the first", () => {
    const ms = buildBrackets([def({ kind: "double", grandFinalReset: true, entrants: seeds(1, 4) })]);
    expect(champions(ms, new Map([["finals:F1", win("T1")]]))).toEqual(["T1"]);
    const lost = new Map([["finals:F1", win("T2", false)]]);
    expect(champions(ms, lost)).toEqual([]);
    expect(champions(ms, lost.set("finals:F2", win("T2", false)))).toEqual(["T2"]);
  });
  it("follows the top seed's bracket into the one its winner goes on to", () => {
    const ms = buildBrackets([
      def({ key: "gold", name: "Gold", entrants: seeds(1, 4) }),
      def({
        key: "last",
        name: "Last",
        entrants: [
          { kind: "championOf", bracket: "gold" },
          { kind: "seed", seed: 5 },
        ],
      }),
    ]);
    const gold = new Map([["gold:W2-1", win("T1")]]);
    expect(champions(ms, gold)).toEqual([]);
    expect(champions(ms, gold.set("last:W1-1", win("T5", false)))).toEqual(["T5"]);
  });
});

describe("names", () => {
  const names = (kind: "single" | "double", size: number) => {
    const ms = buildBrackets([def({ kind, entrants: seeds(1, size) })]);
    return ms.map((m) => gameName(m, ms));
  };
  it("counts single elimination back from the final, with a play-in when few play the first round", () => {
    expect(names("single", 5)).toEqual(["Play-in", "Semifinal 1", "Semifinal 2", "Final"]);
    expect(names("single", 6).slice(0, 3)).toEqual(["Quarterfinal 1", "Quarterfinal 2", "Semifinal 1"]);
    expect(names("single", 9).slice(0, 2)).toEqual(["Play-in", "Quarterfinal 1"]);
    expect(names("single", 10).slice(0, 3)).toEqual(["Play-in 1", "Play-in 2", "Quarterfinal 1"]);
    expect(names("single", 12)[0]).toBe("First round, game 1");
    expect(names("single", 16)[7]).toBe("Round of 16, game 8");
    expect(names("single", 18).slice(0, 3)).toEqual(["Play-in 1", "Play-in 2", "Round of 16, game 1"]);
  });
  it("never repeats a name, whichever kind and size", () => {
    for (const kind of ["single", "double"] as const)
      for (let size = 2; size <= 20; size++) expect(new Set(names(kind, size)).size).toBe(names(kind, size).length);
  });
  it("says which side a double-elimination game is on", () => {
    expect(names("double", 5)).toEqual([
      "Winners round 1",
      "Winners round 2, game 1",
      "Winners round 2, game 2",
      "Winners final",
      "Losers round 1",
      "Losers round 2",
      "Losers final",
      "Championship",
    ]);
  });
});

describe("linked brackets (BVLA playoffs)", () => {
  it("sends the Finals' first-round losers to the Toilet Bowl, each with its own match length", () => {
    const ms = buildBrackets([
      def({ bestOf: 5 }),
      { key: "toilet-bowl", name: "Toilet Bowl", kind: "single", entrants: [{ kind: "losersOf", bracket: "finals", round: 1 }], bestOf: 3 },
    ]);
    expect(ms.filter((m) => m.bracket === "finals").every((m) => m.format.sets === 5)).toBe(true);
    const tb = ms.filter((m) => m.bracket === "toilet-bowl");
    expect(tb).toHaveLength(3);
    expect(tb.every((m) => m.format.sets === 3)).toBe(true);
    const feeds = feedsOf(ms);
    expect(feeds.get("finals:W1-1")).toEqual({
      winnerTo: { match: "finals:W2-1", side: "home" },
      loserTo: { match: "toilet-bowl:W1-1", side: "home" },
    });
    const results = playOut(ms, teams.slice(0, 8));
    // Losers of 1v8, 4v5, 2v7, 3v6 are 8, 5, 7, 6; the best of them (5) wins the Toilet Bowl
    expect(results.get("toilet-bowl:W2-1")?.winner).toBe("T5");
  });

  it("can split the table instead: seeds 1-4 in the Finals, 5-8 in the Toilet Bowl", () => {
    const ms = buildBrackets([def({ entrants: seeds(1, 4) }), def({ key: "toilet-bowl", name: "Toilet Bowl", entrants: seeds(5, 8) })]);
    const results = playOut(ms, teams.slice(0, 8));
    expect(results.get("finals:W2-1")?.winner).toBe("T1");
    expect(results.get("toilet-bowl:W2-1")?.winner).toBe("T5");
  });

  it("drops byes from a linked bracket too", () => {
    // 6 teams: only two first-round games, so only two losers to send on
    const ms = buildBrackets([
      def({ entrants: seeds(1, 6) }),
      { key: "consolation", name: "Consolation", kind: "single", entrants: [{ kind: "losersOf", bracket: "finals", round: 1 }], bestOf: 1 },
    ]);
    const cons = ms.filter((m) => m.bracket === "consolation");
    expect(cons).toHaveLength(1);
    expect(cons[0].round).toBe(1);
  });

  it("refuses bad setups", () => {
    expect(() => buildBrackets([def({ bestOf: 2 })])).toThrow(/odd/);
    expect(() => buildBrackets([def({ entrants: seeds(1, 1) })])).toThrow(/at least 2/);
    expect(() => buildBrackets([def({}), def({})])).toThrow(/Two brackets/);
    expect(() => buildBrackets([def({ entrants: [{ kind: "losersOf", bracket: "nope", round: 1 }, ...seeds(1, 2)] })])).toThrow(
      /no round 1/,
    );
  });
});

describe("double elimination", () => {
  it("has 2n - 1 matches, or 2n with the reset final", () => {
    for (const n of [4, 8, 16]) {
      expect(buildBrackets([def({ kind: "double", entrants: seeds(1, n) })])).toHaveLength(2 * n - 2);
      expect(buildBrackets([def({ kind: "double", entrants: seeds(1, n), grandFinalReset: true })])).toHaveLength(2 * n - 1);
    }
  });

  it("gives every team two losses before it's out", () => {
    for (const n of [3, 4, 5, 6, 8, 11, 16]) {
      const ms = buildBrackets([def({ kind: "double", entrants: seeds(1, n), grandFinalReset: true })]);
      // Upsets everywhere: the worse seed always wins, to push teams through the losers side
      const seeded = teams.slice(0, n);
      const results = playOut(ms, seeded, (a, b) => (seeded.indexOf(a) > seeded.indexOf(b) ? a : b));
      const losses = new Map<string, number>();
      for (const r of results.values()) losses.set(r.loser, (losses.get(r.loser) ?? 0) + 1);
      const champion = [...seeded].filter((t) => (losses.get(t) ?? 0) < 2);
      expect(champion).toHaveLength(1);
      expect([...losses.values()].every((l) => l <= 2)).toBe(true);
    }
  });

  it("skips the reset final when the winners-side team takes the first final", () => {
    const ms = buildBrackets([def({ kind: "double", entrants: seeds(1, 4), grandFinalReset: true })]);
    const results = playOut(ms, teams.slice(0, 4));
    expect(results.has("finals:F1")).toBe(true);
    expect(results.has("finals:F2")).toBe(false);
    const reset = ms.find((m) => m.ifNecessary)!;
    expect(resolveBrackets(ms, teams.slice(0, 4), results).get(reset.key)?.needed).toBe(false);
    expect(roundName(reset, ms)).toBe("Championship game 2 (if needed)");
  });

  it("keeps teams that met apart on the losers side until the losers final", () => {
    const ms = buildBrackets([def({ kind: "double", entrants: seeds(1, 8) })]);
    const seeded = teams.slice(0, 8);
    const results = playOut(ms, seeded);
    const met = new Set<string>();
    const state = resolveBrackets(ms, seeded, results);
    // The losers final takes the winners-final loser, so a repeat there can't always be avoided
    const lbRounds = Math.max(...ms.filter((m) => m.part === "losers").map((m) => m.round));
    const lb = ms.filter((m) => m.part === "losers" && m.round < lbRounds);
    for (const m of ms.filter((x) => x.part === "winners")) met.add([state.get(m.key)!.home, state.get(m.key)!.away].sort().join("|"));
    for (const m of lb) {
      const s = state.get(m.key)!;
      expect(met.has([s.home, s.away].sort().join("|"))).toBe(false);
    }
  });
});

describe("seeding from another bracket", () => {
  it("puts the Toilet Bowl winner in the Finals as the 4th seed", () => {
    const ms = buildBrackets([
      { key: "toilet-bowl", name: "Toilet Bowl", kind: "single", entrants: seeds(5, 8), bestOf: 3 },
      def({ entrants: [...seeds(1, 3), { kind: "championOf", bracket: "toilet-bowl" }], bestOf: 5 }),
    ]);
    // Seed 1 meets the 4th seed: the Toilet Bowl winner
    const opener = ms.find((m) => m.key === "finals:W1-1")!;
    expect(opener.home).toEqual({ kind: "seed", seed: 1 });
    expect(opener.away).toEqual({ kind: "winner", match: "toilet-bowl:W2-1" });
    const names = new Map([
      ["toilet-bowl", "Toilet Bowl"],
      ["finals", "Finals"],
    ]);
    expect(describeSource(opener.away, ms, names)).toBe("Winner of Toilet Bowl");
    expect(feedsOf(ms).get("toilet-bowl:W2-1")).toEqual({ winnerTo: { match: "finals:W1-1", side: "away" } });
    // The best of seeds 5-8 wins the Toilet Bowl, then meets seed 1
    const results = playOut(ms, teams.slice(0, 8));
    expect(resolveBrackets(ms, teams.slice(0, 8), results).get("finals:W1-1")).toMatchObject({ home: "T1", away: "T5" });
    expect(results.get("finals:W2-1")?.winner).toBe("T1");
  });

  it("takes a runner-up too, and a double-elimination winner", () => {
    const ms = buildBrackets([
      { key: "silver", name: "Silver", kind: "double", entrants: seeds(3, 6), bestOf: 1 },
      def({ entrants: [...seeds(1, 2), { kind: "championOf", bracket: "silver" }, { kind: "runnerUpOf", bracket: "silver" }] }),
    ]);
    const names = new Map([["silver", "Silver"]]);
    const sources = ms.filter((m) => m.bracket === "finals" && m.round === 1).flatMap((m) => [m.home, m.away]);
    expect(sources.map((s) => describeSource(s, ms, names))).toEqual(["Seed 1", "Runner-up of Silver", "Seed 2", "Winner of Silver"]);
  });

  it("leaves the bracket's name out of its own games, and says only the name in another's", () => {
    const ms = buildBrackets([
      { key: "silver", name: "Silver", kind: "double", entrants: seeds(3, 6), bestOf: 1, grandFinalReset: true },
      def({ entrants: [...seeds(1, 2), { kind: "championOf", bracket: "silver", viaReset: true }] }),
    ]);
    const names = new Map([["silver", "Silver"]]);
    const [final, second] = ms.filter((m) => m.bracket === "silver" && m.part === "final");
    expect(describeSource(final.away, ms, names, "silver")).toBe("Winner of Losers final");
    const fed = ms.flatMap((m) => [m.home, m.away]).filter((s) => s.kind === "winner" && s.match === second.key);
    expect(fed.map((s) => describeSource(s, ms, names, "finals"))).toEqual(["Winner of Silver"]);
  });

  it("says whether the second final is on", () => {
    const second = { if_necessary: true, home_source: { kind: "winner" as const, match: "f1" } };
    const first = (winner_team_id: string | null) => [{ bracket_key: "f1", home_team_id: "otters", winner_team_id }];
    expect(secondFinal(second, first(null))).toBe("maybe");
    expect(secondFinal(second, first("otters"))).toBe("no");
    expect(secondFinal(second, first("herons"))).toBe("yes");
    expect(secondFinal({ ...second, if_necessary: false }, first("herons"))).toBeNull();
  });

  it("explains what can't be linked", () => {
    expect(() => buildBrackets([def({ entrants: [...seeds(1, 3), { kind: "championOf", bracket: "later" }] })])).toThrow(
      /has to come before/,
    );
    expect(() =>
      buildBrackets([
        { key: "silver", name: "Silver", kind: "double", entrants: seeds(3, 6), bestOf: 1, grandFinalReset: true },
        def({ entrants: [...seeds(1, 2), { kind: "championOf", bracket: "silver" }] }),
      ]),
    ).toThrow(/reset final/);
  });
});
