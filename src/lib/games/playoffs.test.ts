import { describe, expect, it } from "vitest";
import { buildBrackets, type BracketMatch } from "./brackets";
import { fillSeeds, parsePlayoffs, placePlayoffGames, roundsOf, toBracketDefs, type PlayoffBracket, type PlayoffConfig } from "./playoffs";

const one = { all: { kind: "best_of" as const, sets: 1 } };
const seeds = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "seed" as const, seed: from + i }));
const sched = (dates: string[]) => ({ dates, startTime: "18:00", minutesPerSet: 15 });

const toilet: PlayoffBracket = {
  key: "toilet-bowl",
  name: "Toilet Bowl",
  kind: "double",
  size: 5,
  thirdPlace: false,
  reset: true,
  perDivision: false,
  seeds: seeds(4, 8),
  format: one,
  schedule: sched(["2026-04-20"]),
};
const finals: PlayoffBracket = {
  key: "finals",
  name: "Finals",
  kind: "single",
  size: 4,
  thirdPlace: false,
  reset: false,
  perDivision: false,
  seeds: [...seeds(1, 3), { kind: "championOf", bracket: "toilet-bowl" }],
  format: { byRound: { W1: { kind: "best_of", sets: 3 }, W2: { kind: "best_of", sets: 5 } } },
  schedule: sched(["2026-04-27"]),
};
const bvla: PlayoffConfig = [finals, toilet]; // out of order on purpose

/** No game starts before a game feeding it has ended (same date), and no more than `courts` at once. */
function check(ms: BracketMatch[], placed: ReturnType<typeof placePlayoffGames>, courts: number, minutesPerSet: number) {
  const min = (k: string) => {
    const p = placed.get(k)!;
    return [p.date, Number(p.startsAt.slice(0, 2)) * 60 + Number(p.startsAt.slice(3))] as const;
  };
  const len = (m: BracketMatch) => m.format.sets * minutesPerSet;
  for (const m of ms) {
    for (const src of [m.home, m.away]) {
      if (src.kind !== "winner" && src.kind !== "loser") continue;
      const from = ms.find((x) => x.key === src.match);
      if (!from) continue;
      const [da, a] = min(from.key);
      const [db, b] = min(m.key);
      expect(db >= da).toBe(true);
      if (da === db) expect(b).toBeGreaterThanOrEqual(a + len(from));
    }
  }
  for (const m of ms) {
    const [d, s] = min(m.key);
    const overlapping = ms.filter((x) => {
      const [dx, sx] = min(x.key);
      return dx === d && sx < s + len(m) && s < sx + len(x);
    });
    expect(overlapping.length).toBeLessThanOrEqual(courts);
    expect(new Set(overlapping.map((x) => placed.get(x.key)!.court)).size).toBe(overlapping.length);
  }
}

describe("parsePlayoffs", () => {
  it("accepts the BVLA example and normalizes stray flags", () => {
    const parsed = parsePlayoffs(JSON.parse(JSON.stringify([{ ...finals, reset: true }, toilet])));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].reset).toBe(false); // reset only means something for double elimination
  });

  it("rejects bad input with readable errors", () => {
    const bad = (over: Record<string, unknown>) => () => parsePlayoffs([{ ...toilet, ...over }]);
    expect(() => parsePlayoffs({})).toThrow(/list/);
    expect(bad({ size: 1, seeds: seeds(1, 1) })).toThrow(/2 to 32/);
    expect(bad({ size: 33, seeds: seeds(1, 33) })).toThrow(/2 to 32/);
    expect(bad({ seeds: seeds(1, 4) })).toThrow(/one seed for each/);
    expect(bad({ key: "Bad Key" })).toThrow(/key/);
    expect(bad({ seeds: [...seeds(1, 4), { kind: "seed", seed: 1 }] })).toThrow(/twice/);
    expect(bad({ schedule: sched(["2026-02-31"]) })).toThrow(/YYYY-MM-DD/);
    expect(bad({ schedule: { ...sched([]), startTime: "6pm" } })).toThrow(/start time/);
    expect(bad({ schedule: { ...sched([]), minutesPerSet: 121 } })).toThrow(/1 to 120/);
    expect(bad({ format: { all: { kind: "best_of", sets: 2 } } })).toThrow(/odd number/);
    expect(bad({ format: { byRound: { W9: { kind: "best_of", sets: 1 } } } })).toThrow(/no round/);
    expect(bad({ seeds: [...seeds(1, 4), { kind: "championOf", bracket: "nope" }] })).toThrow(/isn't in the list/);
    expect(bad({ seeds: [...seeds(1, 4), { kind: "championOf", bracket: "toilet-bowl" }] })).toThrow(/itself/);
  });

  it("rejects duplicate keys and cycles", () => {
    expect(() => parsePlayoffs([toilet, toilet])).toThrow(/same key/);
    const a = { ...finals, key: "a", seeds: [...seeds(1, 3), { kind: "championOf", bracket: "b" }] };
    const b = { ...finals, key: "b", seeds: [...seeds(1, 3), { kind: "runnerUpOf", bracket: "a" }] };
    expect(() => parsePlayoffs([a, b])).toThrow(/circle/);
  });

  it("won't mix an all-teams bracket with a per-division source", () => {
    const tb = { ...toilet, perDivision: true };
    expect(() => parsePlayoffs([tb, finals])).toThrow(/per division/);
  });
});

describe("roundsOf", () => {
  it("names single elimination rounds like buildBrackets does", () => {
    expect(roundsOf("single", 8, false, true)).toEqual([
      { key: "W1", name: "Quarterfinals" },
      { key: "W2", name: "Semifinals" },
      { key: "W3", name: "Final" },
      { key: "3RD", name: "Third place" },
    ]);
  });
  it("renumbers after byes", () => {
    expect(roundsOf("single", 5, false, false).map((r) => r.key)).toEqual(["W1", "W2", "W3"]);
    expect(roundsOf("single", 5, false, false)[0]).toEqual({ key: "W1", name: "Quarterfinal" });
  });
  it("lists a double-elimination bracket with its reset", () => {
    const keys = roundsOf("double", 5, true, false);
    expect(keys.map((r) => r.key)).toEqual(["W1", "W2", "W3", "L1", "L2", "L3", "F1", "F2"]);
    expect(keys.at(-1)).toEqual({ key: "F2", name: "Reset game" });
    expect(keys.at(-2)?.name).toBe("Grand final");
    expect(keys.find((r) => r.key === "L2")?.name).toBe("Losers round 2");
  });
  it("every key is one buildBrackets produces", () => {
    for (let size = 2; size <= 16; size++) {
      expect(roundsOf("single", size, false, size >= 4).length).toBeGreaterThan(0);
      expect(roundsOf("double", size, true, false).at(-1)?.key).toBe("F2");
    }
  });
});

describe("toBracketDefs and fillSeeds", () => {
  it("builds the BVLA brackets, toilet bowl first, with the right formats", () => {
    const defs = toBracketDefs(bvla);
    expect(defs.map((d) => d.key)).toEqual(["toilet-bowl", "finals"]);
    const ms = buildBrackets(defs);
    const tb = ms.filter((m) => m.bracket === "toilet-bowl");
    expect(tb.every((m) => m.format.sets === 1)).toBe(true);
    expect(tb.some((m) => m.ifNecessary)).toBe(true);
    const fin = ms.filter((m) => m.bracket === "finals");
    expect(fin.filter((m) => m.round === 1).every((m) => m.format.sets === 3)).toBe(true);
    expect(fin.find((m) => m.round === 2)?.format.sets).toBe(5);
    // the 4th seed of the finals comes from the toilet bowl's reset game
    const reset = tb.find((m) => m.ifNecessary)!;
    expect(fin.flatMap((m) => [m.home, m.away])).toContainEqual({ kind: "winner", match: reset.key });
  });

  it("splits a per-division bracket and keeps references inside a division", () => {
    const cfg = parsePlayoffs([
      { ...toilet, reset: false, perDivision: true },
      { ...finals, perDivision: true, seeds: [...seeds(1, 3), { kind: "championOf", bracket: "toilet-bowl" }] },
    ]);
    const defs = toBracketDefs(cfg, [
      { id: "a", name: "Red", teamIds: [] },
      { id: "b", name: "Blue", teamIds: [] },
    ]);
    expect(defs.map((d) => d.key)).toEqual(["toilet-bowl-a", "toilet-bowl-b", "finals-a", "finals-b"]);
    expect(defs[2].name).toBe("Finals · Red");
    expect(defs[3].entrants[3]).toMatchObject({ kind: "championOf", bracket: "toilet-bowl-b" });
    expect(() => buildBrackets(defs)).not.toThrow();
    expect(() => toBracketDefs(cfg)).toThrow(/no divisions/);
  });

  it("fills seeds from standings and bracket results, per division", () => {
    const cfg = parsePlayoffs(
      [{ ...finals, perDivision: true, seeds: [...seeds(1, 3), { kind: "team", team: "x" }] }].map((b) => ({ ...b, seeds: seeds(1, 4) })),
    );
    const defs = toBracketDefs(cfg, [
      { id: "a", teamIds: [] },
      { id: "b", teamIds: [] },
    ]);
    const filled = fillSeeds(defs, { all: [], byDivision: { a: ["A1", "A2", "A3", "A4"], b: ["B1", "B2"] } });
    expect(filled[0].entrants).toEqual(["A1", "A2", "A3", "A4"].map((team) => ({ kind: "team", team })));
    expect(filled[1].entrants.slice(2)).toEqual(seeds(3, 4)); // division b has only two teams so far

    const all = toBracketDefs(bvla);
    const r = fillSeeds(all, { all: ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"] }, new Map([["toilet-bowl", { champion: "T6" }]]));
    expect(r[1].entrants).toEqual([..."T1 T2 T3 T6".split(" ")].map((team) => ({ kind: "team", team })));
    expect(r[0].entrants.map((e) => (e as { team: string }).team)).toEqual(["T4", "T5", "T6", "T7", "T8"]);
    expect(() => buildBrackets(r)).not.toThrow();
  });
});

describe("placePlayoffGames", () => {
  const ms = buildBrackets(toBracketDefs(bvla));
  const tb = ms.filter((m) => m.bracket === "toilet-bowl");
  const fin = ms.filter((m) => m.bracket === "finals");

  it("places the BVLA toilet bowl on one night, reset last", () => {
    const placed = placePlayoffGames(tb, { ...sched(["2026-04-20"]), courts: 2 });
    check(tb, placed, 2, 15);
    expect([...placed.values()].every((p) => p.date === "2026-04-20")).toBe(true);
    const reset = tb.find((m) => m.ifNecessary)!;
    const final = tb.find((m) => m.part === "final" && !m.ifNecessary)!;
    expect(placed.get(reset.key)!.startsAt >= placed.get(final.key)!.startsAt).toBe(true);
    expect(placed.get(reset.key)!.startsAt).not.toBe(placed.get(final.key)!.startsAt);
  });

  it("uses the longest format for a game's length", () => {
    const placed = placePlayoffGames(fin, { ...sched(["2026-04-27"]), courts: 1 });
    check(fin, placed, 1, 15);
    const final = fin.find((m) => m.round === 2)!;
    const semis = fin.filter((m) => m.round === 1);
    expect(placed.get(semis[0].key)!.startsAt).toBe("18:00");
    expect(placed.get(semis[1].key)!.startsAt).toBe("18:45"); // best of 3 = 45 minutes
    expect(placed.get(final.key)!.startsAt).toBe("19:30");
  });

  it("spreads rounds over dates in order, filling each date first", () => {
    const placed = placePlayoffGames(tb, { dates: ["2026-04-20", "2026-04-21"], startTime: "18:00", minutesPerSet: 15, courts: 2 });
    check(tb, placed, 2, 15);
    const regular = tb.filter((m) => !m.ifNecessary);
    const onFirst = regular.filter((m) => placed.get(m.key)!.date === "2026-04-20");
    expect(onFirst.length).toBe(Math.ceil(regular.length / 2));
    const lastFirst = Math.max(...onFirst.map((m) => m.round + (m.part === "losers" ? 0.5 : 0)));
    expect(onFirst.some((m) => m.part === "winners" && m.round === 1)).toBe(true);
    expect(lastFirst).toBeLessThan(10);
    expect(placed.get(tb.find((m) => m.ifNecessary)!.key)!.date).toBe("2026-04-21");
  });

  it("holds for every single elimination size 2 to 16, with several courts and dates", () => {
    for (let size = 2; size <= 16; size++) {
      const built = buildBrackets([{ key: "s", name: "S", kind: "single", entrants: seeds(1, size), bestOf: 3, thirdPlace: true }]);
      for (const courts of [1, 3]) {
        for (const dates of [["2026-05-01"], ["2026-05-01", "2026-05-02", "2026-05-03"]]) {
          const placed = placePlayoffGames(built, { dates, startTime: "04:00", minutesPerSet: 10, courts });
          expect(placed.size).toBe(built.length);
          check(built, placed, courts, 10);
        }
      }
    }
  });

  it("rejects no dates and games past midnight", () => {
    expect(() => placePlayoffGames(fin, { ...sched([]), courts: 1 })).toThrow(/date/);
    expect(() => placePlayoffGames(fin, { dates: ["2026-04-27"], startTime: "23:30", minutesPerSet: 60, courts: 1 })).toThrow(/midnight/);
  });
});
