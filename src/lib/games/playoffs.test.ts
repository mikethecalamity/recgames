import { describe, expect, it } from "vitest";
import { buildBrackets, type BracketMatch } from "./brackets";
import {
  fillSeeds,
  fitPlayoffs,
  freshPlayoffs,
  parsePlayoffs,
  playoffsOutdated,
  placePlayoffGames,
  roundsOf,
  toBracketDefs,
  type PlayoffBracket,
  type PlayoffConfig,
} from "./playoffs";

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

it("a copy for a new season has no dates, and seeds in place of last season's teams", () => {
  const picked: PlayoffConfig = [
    toilet,
    { ...finals, seeds: [{ kind: "team", team: "x" }, seeds(1, 1)[0], { kind: "team", team: "y" }, finals.seeds[3]] },
  ];
  const fresh = parsePlayoffs(freshPlayoffs(picked));
  expect(fresh.flatMap((b) => b.schedule.dates)).toEqual([]);
  expect(fresh.find((b) => b.key === "finals")!.seeds).toEqual([...seeds(2, 2), ...seeds(1, 1), ...seeds(3, 3), finals.seeds[3]]);
  expect(picked[0].schedule.dates).toEqual(["2026-04-20"]);
});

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

  it("reads saved playoffs that still have a perDivision setting, ignoring it", () => {
    expect(parsePlayoffs([{ ...toilet, perDivision: true }, finals])).toEqual(parsePlayoffs([toilet, finals]));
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
    expect(roundsOf("single", 5, false, false)[0]).toEqual({ key: "W1", name: "Play-in" });
  });
  it("lists a double-elimination bracket with its reset", () => {
    const keys = roundsOf("double", 5, true, false);
    expect(keys.map((r) => r.key)).toEqual(["W1", "W2", "W3", "L1", "L2", "L3", "F1", "F2"]);
    expect(keys.at(-1)).toEqual({ key: "F2", name: "Final game 2 (if needed)" });
    expect(keys.at(-2)?.name).toBe("Final");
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

  it("fills seeds from standings and bracket results", () => {
    const all = toBracketDefs(bvla);
    const r = fillSeeds(all, ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"], new Map([["toilet-bowl", { champion: "T6" }]]));
    expect(r[1].entrants).toEqual([..."T1 T2 T3 T6".split(" ")].map((team) => ({ kind: "team", team })));
    expect(r[0].entrants.map((e) => (e as { team: string }).team)).toEqual(["T4", "T5", "T6", "T7", "T8"]);
    expect(() => buildBrackets(r)).not.toThrow();
  });
});

describe("placePlayoffGames", () => {
  it("puts the final on the first venue when the third-place game is beside it", () => {
    const seeds = [1, 2, 3, 4].map((seed) => ({ kind: "seed" as const, seed }));
    const ms = buildBrackets([{ key: "g", name: "Gold", kind: "single", entrants: seeds, bestOf: 1, thirdPlace: true }]);
    const at = placePlayoffGames(ms, { ...sched(["2026-04-20"]), courts: 2 });
    expect([at.get("g:W2-1"), at.get("g:3RD")].map((x) => x!.court)).toEqual([0, 1]);
    expect(at.get("g:W2-1")!.startsAt).toBe(at.get("g:3RD")!.startsAt);
  });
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

  it("starts each date at its own time", () => {
    const dates = ["2026-04-20", "2026-04-21"];
    const placed = placePlayoffGames(tb, { ...sched(dates), startTimes: ["19:00", "18:30"], courts: 2 });
    check(tb, placed, 2, 15);
    const first = (d: string) => [...placed.values()].flatMap((p) => (p.date === d ? [p.startsAt] : [])).sort()[0];
    expect(dates.map(first)).toEqual(["19:00", "18:30"]);
  });

  it("works around taken courts without letting a later round go first", () => {
    const taken = [{ date: "2026-04-27", court: 0, from: 18 * 60 + 20, to: 20 * 60 }];
    const placed = placePlayoffGames(fin, { ...sched(["2026-04-27"]), courts: 1, taken });
    check(fin, placed, 1, 15);
    expect([...placed.values()].map((p) => p.startsAt).sort()[0]).toBe("20:00"); // no room for best of 3 before it
  });

  it("keeps a start time for each date, and none for a new season", () => {
    const [b] = parsePlayoffs([{ ...toilet, schedule: { ...sched(["2026-04-20", "2026-04-21"]), startTimes: ["19:00"] } }]);
    expect(b.schedule.startTimes).toEqual(["19:00", "18:00"]);
    expect(freshPlayoffs([b])[0].schedule).toEqual(sched([]));
    expect(() => parsePlayoffs([{ ...toilet, schedule: { ...sched([]), startTimes: ["7pm"] } }])).toThrow(/start time/);
  });

  it("rejects no dates and games past midnight", () => {
    expect(() => placePlayoffGames(fin, { ...sched([]), courts: 1 })).toThrow(/date/);
    expect(() => placePlayoffGames(fin, { dates: ["2026-04-27"], startTime: "23:30", minutesPerSet: 60, courts: 1 })).toThrow(/midnight/);
  });
});

describe("fitPlayoffs", () => {
  const tier = (key: string, from: number, to: number): PlayoffBracket => ({
    ...finals,
    key,
    name: key,
    size: to - from + 1,
    seeds: seeds(from, to),
    format: one,
  });
  const tiers = [tier("gold", 1, 4), tier("silver", 5, 8), tier("plastic", 9, 10)];
  const sizes = (n: number) => fitPlayoffs(tiers, n).config.map((b) => `${b.key} ${b.size}`);

  it("skips a bracket with fewer than two teams and shrinks a partly filled one", () => {
    expect(fitPlayoffs(tiers, 10)).toEqual({ config: tiers, skipped: [] });
    expect(fitPlayoffs(tiers, 9).skipped).toEqual(["plastic"]);
    expect(sizes(8)).toEqual(["gold 4", "silver 4"]);
    expect(sizes(7)).toEqual(["gold 4", "silver 3"]);
    expect(sizes(5)).toEqual(["gold 4"]);
  });

  it("sends a skipped bracket's only team straight on, and drops a place nobody can fill", () => {
    const four = fitPlayoffs(bvla, 4);
    expect(four.skipped).toEqual(["Toilet Bowl"]);
    expect(four.config[0].seeds).toEqual(seeds(1, 4));
    expect(fitPlayoffs(bvla, 3).config.map((b) => b.size)).toEqual([3]);
  });

  it("keeps the final's match length when rounds go away", () => {
    const big = {
      ...finals,
      size: 8,
      seeds: seeds(1, 8),
      format: { byRound: { W1: one.all, W2: { kind: "best_of" as const, sets: 3 }, W3: { kind: "best_of" as const, sets: 5 } } },
    };
    expect(fitPlayoffs([big], 4).config[0].format).toEqual({
      byRound: { W1: { kind: "best_of", sets: 3 }, W2: { kind: "best_of", sets: 5 } },
    });
  });

  it("always leaves playoffs that can be saved and built, for any number of teams", () => {
    for (const config of [tiers, bvla, [{ ...finals, thirdPlace: true, size: 8, seeds: seeds(1, 8), format: one }]])
      for (let n = 1; n <= 10; n++) {
        const { config: fitted } = fitPlayoffs(config, n);
        expect(parsePlayoffs(fitted)).toEqual(fitted);
        const ms = buildBrackets(toBracketDefs(fitted));
        expect(ms.length > 0).toBe(n > 1);
        expect(playoffsOutdated(fitted, ms)).toBe(false);
      }
  });

  it("notices when teams joined or left after the brackets were made", () => {
    const made = (n: number) => buildBrackets(toBracketDefs(fitPlayoffs(tiers, n).config));
    expect(playoffsOutdated(fitPlayoffs(tiers, 8).config, made(10))).toBe(true);
    expect(playoffsOutdated(fitPlayoffs(tiers, 10).config, made(8))).toBe(true);
    expect(playoffsOutdated(fitPlayoffs(tiers, 8).config, [])).toBe(false);
  });
});
