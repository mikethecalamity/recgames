import { describe, expect, it } from "vitest";
import { lexLess } from "./anneal";
import {
  RANKED,
  RULES,
  withSoft,
  RULE_LABELS,
  scheduleReport,
  solveSeason,
  type LineupGame,
  type SolvedGame,
  type SolverInput,
  type SolverResult,
} from "./season-solver";

const teams = (n: number) => Array.from({ length: n }, (_, i) => `Team${i + 1}`);
const pairKey = (a: string, b: string) => [a, b].sort().join("|");

/** Games a team plays in a week (0 or 1 of them) */
const gameOf = (r: SolverResult, week: number, team: string) =>
  r.games.find((g) => g.week === week && (g.home === team || g.away === team));

/** Checks the hard rules straight from the games. */
function expectHardRules(input: SolverInput, r: SolverResult) {
  const n = input.teams.length;
  const v = n % 2 ? n + 1 : n;
  const rounds = v - 1;

  // Sorted by week, slot, court
  for (let i = 1; i < r.games.length; i++) {
    const a = r.games[i - 1];
    const b = r.games[i];
    expect(a.week - b.week || a.slot - b.slot || a.court - b.court).toBeLessThan(0);
  }

  for (let w = 0; w < input.weeks; w++) {
    const games = r.games.filter((g) => g.week === w);
    expect(games).toHaveLength(Math.floor(n / 2));
    // Nobody twice in a week
    const playing = games.flatMap((g) => [g.home, g.away]);
    expect(new Set(playing).size).toBe(playing.length);
    // Bounds, and no two games in one cell
    const cells = games.map((g) => {
      expect(g.slot).toBeGreaterThanOrEqual(0);
      expect(g.slot).toBeLessThan(input.slots);
      expect(g.court).toBeGreaterThanOrEqual(0);
      expect(g.court).toBeLessThan(input.courts);
      return `${g.slot}|${g.court}`;
    });
    expect(new Set(cells).size).toBe(cells.length);
    // Byes are exactly the teams not playing
    const sitting = input.teams.filter((t) => !playing.includes(t));
    expect(sitting).toHaveLength(n % 2);
    expect(r.byes.filter((b) => b.week === w).map((b) => b.team)).toEqual(sitting);
  }
  expect(r.byes).toHaveLength(n % 2 ? input.weeks : 0);

  // Round robin per cycle
  const cycles = Math.ceil(input.weeks / rounds);
  for (let c = 0; c < cycles; c++) {
    const from = c * rounds;
    const to = Math.min(input.weeks, from + rounds);
    const seen = new Map<string, number>();
    for (const g of r.games.filter((g) => g.week >= from && g.week < to)) {
      const k = pairKey(g.home, g.away);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    expect([...seen.values()].every((x) => x === 1)).toBe(true);
    if (to - from === rounds) expect(seen.size).toBe((n * (n - 1)) / 2);
    // One bye per team in a full cycle
    if (n % 2 && to - from === rounds) {
      const byeTeams = r.byes.filter((b) => b.week >= from && b.week < to).map((b) => b.team);
      expect([...byeTeams].sort()).toEqual([...input.teams].sort());
    }
  }
}

const shapes: { name: string; input: SolverInput }[] = [
  { name: "4 teams, 1 slot x 2 courts, 6 weeks", input: { teams: teams(4), weeks: 6, slots: 1, courts: 2 } },
  { name: "6 teams, 3 slots x 1 court, 10 weeks", input: { teams: teams(6), weeks: 10, slots: 3, courts: 1 } },
  { name: "8 teams, 2x2, 14 weeks", input: { teams: teams(8), weeks: 14, slots: 2, courts: 2 } },
  { name: "8 teams, 2x2, 12 weeks (7 + 5)", input: { teams: teams(8), weeks: 12, slots: 2, courts: 2 } },
  { name: "5 teams with byes, 1 slot x 2 courts, 10 weeks", input: { teams: teams(5), weeks: 10, slots: 1, courts: 2 } },
  { name: "7 teams with byes, 2x2, 7 weeks", input: { teams: teams(7), weeks: 7, slots: 2, courts: 2 } },
];

describe("solveSeason hard rules", () => {
  for (const { name, input } of shapes) {
    it(`holds the hard rules for ${name}`, () => {
      const r = solveSeason({ ...input, seed: 3, movesPerRule: 4000 });
      expectHardRules(input, r);
      // One night a week: no days to split
      expect(r.scores.map((s) => s.rule)).toEqual(RULES.filter((x) => !x.startsWith("day_")));
      expect(r.firstWeekLayout).toBeNull();
    }, 15_000);
  }

  it("gives each team exactly one bye per cycle with 5 teams over 10 weeks", () => {
    const r = solveSeason({ teams: teams(5), weeks: 10, slots: 1, courts: 2, seed: 2, movesPerRule: 4000 });
    for (const [from, to] of [
      [0, 5],
      [5, 10],
    ]) {
      const byes = r.byes.filter((b) => b.week >= from && b.week < to).map((b) => b.team);
      expect(new Set(byes).size).toBe(5);
    }
  });

  it("keeps a short last cycle free of repeated pairs", () => {
    const r = solveSeason({ teams: teams(8), weeks: 12, slots: 2, courts: 2, seed: 5, movesPerRule: 4000 });
    const last = r.games.filter((g) => g.week >= 7).map((g) => pairKey(g.home, g.away));
    expect(last).toHaveLength(20);
    expect(new Set(last).size).toBe(last.length);
  }, 15_000);
});

describe("solveSeason BVLA Spring 2027 setup", () => {
  const T = teams(8);
  const lineup = (rows: [number, number, number, number][]): LineupGame[] =>
    rows.map(([slot, court, h, a]) => ({ slot, court, home: T[h - 1], away: T[a - 1] }));
  const defaultLineup = lineup([
    [0, 0, 1, 2],
    [0, 1, 3, 4],
    [1, 0, 5, 6],
    [1, 1, 7, 8],
  ]);
  const alternate = lineup([
    [0, 0, 1, 2],
    [0, 1, 5, 6],
    [1, 0, 3, 4],
    [1, 1, 7, 8],
  ]);
  const input: SolverInput = {
    teams: T,
    weeks: 14,
    slots: 2,
    courts: 2,
    firstWeek: [defaultLineup, alternate],
    mirrorFinalWeek: true,
    keepApart: [["Team2", "Team3"]],
    seed: 1,
  };

  it("meets the locked lineups, mirror, splits and keep-apart rules", () => {
    const r = solveSeason(input);
    expectHardRules(input, r);

    // Week 1 is exactly one of the lineups
    expect([0, 1]).toContain(r.firstWeekLayout);
    const chosen = input.firstWeek![r.firstWeekLayout!];
    const week1 = r.games.filter((g) => g.week === 0).map(({ slot, court, home, away }) => ({ slot, court, home, away }));
    expect(week1).toEqual([...chosen].sort((a, b) => a.slot - b.slot || a.court - b.court));

    // Week 14 is its mirror
    const week14 = r.games.filter((g) => g.week === 13).map(({ slot, court, home, away }) => ({ slot, court, home, away }));
    const mirrored = chosen
      .map((g) => ({ slot: 1 - g.slot, court: 1 - g.court, home: g.away, away: g.home }))
      .sort((a, b) => a.slot - b.slot || a.court - b.court);
    expect(week14).toEqual(mirrored);

    // 7 early / 7 late and 7 on each court
    const report = scheduleReport(T, 14, 2, 2, r.games);
    for (const t of report) {
      expect(t.played).toBe(14);
      expect(t.slots).toEqual([7, 7]);
      expect(t.courts).toEqual([7, 7]);
      expect(t.timeLongest).toBeLessThanOrEqual(2);
    }

    // Team2 and Team3 never at the same time unless they meet
    for (let w = 0; w < 14; w++) {
      const a = gameOf(r, w, "Team2")!;
      const b = gameOf(r, w, "Team3")!;
      if (a.slot === b.slot) expect(a).toBe(b);
    }

    // No rematch in back-to-back weeks
    for (let w = 1; w < 14; w++) {
      const prev = new Set(r.games.filter((g) => g.week === w - 1).map((g) => pairKey(g.home, g.away)));
      for (const g of r.games.filter((g) => g.week === w)) expect(prev.has(pairKey(g.home, g.away))).toBe(false);
    }

    // The scores agree for the top rules
    for (const rule of ["no_rematch_b2b", "time_split", "court_split", "keep_apart", "time_streaks"]) {
      expect(r.scores.find((s) => s.rule === rule)!.value).toBe(0);
    }
  }, 30_000);
});

describe("withSoft", () => {
  it("puts repeats last, in the order of the even splits, then home and away", () => {
    expect(withSoft(RANKED).slice(RANKED.length)).toEqual([
      "day_streaks",
      "time_streaks",
      "court_streaks",
      "day_b2b",
      "time_b2b",
      "court_b2b",
      "home_away",
    ]);
    expect(withSoft(["court_split", "keep_apart", "time_split"])).toEqual([
      "court_split",
      "keep_apart",
      "time_split",
      "court_streaks",
      "time_streaks",
      "court_b2b",
      "time_b2b",
      "home_away",
    ]);
  });
});

describe("solveSeason rematches", () => {
  // Half a round robin, rounded down: 3 weeks with 8 teams, 4 with 10 (5 when byes stretch it to 12 weeks), 2 with 6
  for (const [n, slots, courts, weeks, gap] of [
    [8, 2, 2, 14, 3],
    [8, 2, 2, 10, 3],
    [7, 2, 2, 14, 3],
    [6, 3, 1, 10, 2],
    [10, 5, 1, 14, 4],
    [10, 2, 2, 24, 5],
  ])
    it(`keeps ${n} teams' rematches ${gap} weeks apart over ${weeks} weeks`, () => {
      const r = solveSeason({ teams: teams(n), weeks, slots, courts, seed: 3, movesPerRule: 2000 });
      const last = new Map<string, number>();
      let rematches = 0;
      for (const g of r.games) {
        const key = pairKey(g.home, g.away);
        if (last.has(key)) {
          rematches++;
          expect(g.week - last.get(key)!).toBeGreaterThanOrEqual(gap);
        }
        last.set(key, g.week);
      }
      expect(rematches).toBeGreaterThan(0);
    });

  it("still finds a schedule when locked games put a rematch closer", () => {
    const [a, b] = teams(8);
    const locked = [6, 8].map((week) => ({ week, slot: 0, court: 0, home: a, away: b }));
    const r = solveSeason({ teams: teams(8), weeks: 14, slots: 2, courts: 2, seed: 3, movesPerRule: 1000, locked });
    expect(r.games).toEqual(expect.arrayContaining(locked));
  });
});

describe("solveSeason determinism", () => {
  it("gives identical games for the same seed", () => {
    const input: SolverInput = { teams: teams(6), weeks: 10, slots: 3, courts: 1, seed: 11, movesPerRule: 4000 };
    const a = solveSeason(input);
    const b = solveSeason({ ...input });
    expect(b.games).toEqual(a.games);
    expect(b.byes).toEqual(a.byes);
    expect(b.scores).toEqual(a.scores);
  });
});

describe("solveSeason requests", () => {
  it("meets a dated early request when nothing above it conflicts", () => {
    const input: SolverInput = {
      teams: teams(4),
      weeks: 6,
      slots: 2,
      courts: 1,
      requests: [{ team: "Team3", kind: "early", week: 2 }],
      seed: 4,
      movesPerRule: 10_000,
    };
    const r = solveSeason(input);
    expectHardRules(input, r);
    expect(gameOf(r, 2, "Team3")!.slot).toBe(0);
    expect(r.scores.find((s) => s.rule === "dated_requests")!.value).toBe(0);
  });

  it("meets a dated late request", () => {
    const input: SolverInput = {
      teams: teams(4),
      weeks: 6,
      slots: 2,
      courts: 1,
      requests: [{ team: "Team1", kind: "late", week: 4 }],
      seed: 4,
      movesPerRule: 10_000,
    };
    const r = solveSeason(input);
    expect(gameOf(r, 4, "Team1")!.slot).toBe(1);
  });

  it("honors a bye request with an odd team count", () => {
    const input: SolverInput = {
      teams: teams(5),
      weeks: 10,
      slots: 2,
      courts: 1,
      requests: [{ team: "Team4", kind: "bye", week: 3 }],
      rules: ["no_rematch_b2b", "time_split", "bye_requests"],
      seed: 6,
      movesPerRule: 10_000,
    };
    const r = solveSeason(input);
    expectHardRules(input, r);
    expect(r.byes.find((b) => b.week === 3)!.team).toBe("Team4");
    expect(gameOf(r, 3, "Team4")).toBeUndefined();
    expect(r.scores.find((s) => s.rule === "bye_requests")!.value).toBe(0);
  });

  it("moves a season-long late request toward late without breaking the time split", () => {
    const base: SolverInput = { teams: teams(4), weeks: 6, slots: 2, courts: 1, seed: 1, movesPerRule: 10_000 };
    const r = solveSeason({ ...base, requests: [{ team: "Team1", kind: "late" }] });
    expectHardRules(base, r);
    expect(r.scores.find((s) => s.rule === "time_split")!.value).toBe(0);
    const t1 = scheduleReport(base.teams, 6, 2, 1, r.games).find((t) => t.team === "Team1")!;
    expect(t1.slots).toEqual([3, 3]);
    // Season requests count games not in the requested slot: at best the 3 early ones
    expect(r.scores.find((s) => s.rule === "season_requests")!.value).toBe(3);
  });

  it("reaches an even time split for 4 teams on 2 slots x 1 court over 6 weeks, whatever the seed", () => {
    // Feasible by hand: Team1 early in cycle one's three rounds, the other three teams early in cycle two's
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const r = solveSeason({ teams: teams(4), weeks: 6, slots: 2, courts: 1, seed, movesPerRule: 10_000 });
      expect(r.scores.find((s) => s.rule === "time_split")!.value, `seed ${seed}`).toBe(0);
    }
  }, 20_000);

  it("only works on the rules it is given", () => {
    const r = solveSeason({
      teams: teams(4),
      weeks: 6,
      slots: 2,
      courts: 1,
      rules: ["time_split", "home_away"],
      seed: 1,
      movesPerRule: 3000,
    });
    expect(r.scores.map((s) => s.rule)).toEqual(["time_split", "home_away"]);
  });
});

describe("solveSeason errors", () => {
  const base: SolverInput = { teams: teams(4), weeks: 6, slots: 1, courts: 2, movesPerRule: 100 };
  const lineup = (rows: [number, number, string, string][]): LineupGame[] =>
    rows.map(([slot, court, home, away]) => ({ slot, court, home, away }));

  it("rejects a duplicate team", () => {
    expect(() => solveSeason({ ...base, teams: ["Team1", "Team2", "Team2", "Team4"] })).toThrow(/once/);
  });

  it("rejects a lineup with the wrong number of games", () => {
    expect(() => solveSeason({ ...base, firstWeek: [lineup([[0, 0, "Team1", "Team2"]])] })).toThrow(/needs 2 games/);
  });

  it("rejects a lineup with a team twice", () => {
    expect(() =>
      solveSeason({
        ...base,
        firstWeek: [
          lineup([
            [0, 0, "Team1", "Team2"],
            [0, 1, "Team2", "Team3"],
          ]),
        ],
      }),
    ).toThrow(/twice/);
  });

  it("rejects mirrorFinalWeek with only one cycle", () => {
    expect(() => solveSeason({ ...base, weeks: 3, mirrorFinalWeek: true })).toThrow(/more than one round robin/);
  });

  it("rejects a locked lineup or a mirrored final week when teams sit out every week", () => {
    expect(() => solveSeason({ ...base, teams: teams(6), weeks: 10, slots: 1, courts: 2, mirrorFinalWeek: true })).toThrow(
      /don't work yet/,
    );
  });

  it("rejects a bye request when nobody sits out", () => {
    expect(() => solveSeason({ ...base, requests: [{ team: "Team1", kind: "bye", week: 1 }] })).toThrow(/can't have a bye/);
  });

  it("rejects a request for an unknown team", () => {
    expect(() => solveSeason({ ...base, requests: [{ team: "Nobody", kind: "early", week: 1 }] })).toThrow(/isn't one of the teams/);
  });

  it("rejects a bye request with no week", () => {
    expect(() => solveSeason({ ...base, teams: teams(5), requests: [{ team: "Team1", kind: "bye" }] })).toThrow(/needs a week/);
  });

  it("rejects a request outside the season", () => {
    expect(() => solveSeason({ ...base, requests: [{ team: "Team1", kind: "early", week: 6 }] })).toThrow(/outside the season/);
  });

  it("rejects fewer than 2 teams", () => {
    expect(() => solveSeason({ ...base, teams: ["Team1"] })).toThrow(/at least 2 teams/);
  });

  it("throws Error instances", () => {
    expect(() => solveSeason({ ...base, teams: ["A", "A", "B", "C"] })).toThrow(Error);
  });
});

describe("scheduleReport", () => {
  it("writes E/L patterns for two slots and - for byes", () => {
    const input: SolverInput = { teams: teams(5), weeks: 5, slots: 2, courts: 1, seed: 2, movesPerRule: 4000 };
    const r = solveSeason(input);
    const report = scheduleReport(input.teams, 5, 2, 1, r.games);
    for (const t of report) {
      expect(t.timePattern).toHaveLength(5);
      expect(t.timePattern).toMatch(/^[EL-]{5}$/);
      expect(t.courtPattern).toMatch(/^[1-]{5}$/);
      expect(t.played).toBe(4);
      expect(t.timePattern.split("-")).toHaveLength(2);
      const bye = r.byes.find((b) => b.team === t.team)!;
      expect(t.timePattern[bye.week]).toBe("-");
      expect(t.courtPattern[bye.week]).toBe("-");
    }
  });

  it("reports counts, home games and runs from the games given", () => {
    const games = [
      { week: 0, slot: 0, court: 0, home: "A", away: "B" },
      { week: 1, slot: 0, court: 1, home: "B", away: "A" },
      { week: 2, slot: 1, court: 1, home: "A", away: "B" },
    ];
    const [a] = scheduleReport(["A", "B"], 3, 2, 2, games);
    expect(a.timePattern).toBe("EEL");
    expect(a.courtPattern).toBe("122");
    expect(a.slots).toEqual([2, 1]);
    expect(a.courts).toEqual([1, 2]);
    expect(a.home).toBe(2);
    expect(a.timeB2b).toBe(1);
    expect(a.timeLongest).toBe(2);
    expect(a.courtB2b).toBe(1);
    expect(a.courtLongest).toBe(2);
  });

  it("uses slot numbers when there are not two slots", () => {
    const games = [{ week: 0, slot: 2, court: 0, home: "A", away: "B" }];
    const [a] = scheduleReport(["A", "B"], 2, 3, 1, games);
    expect(a.timePattern).toBe("3-");
  });
});

describe("rule labels", () => {
  it("has a label for every rule", () => {
    for (const rule of RANKED) expect(RULE_LABELS[rule]).toBeTruthy();
  });
});

describe("solveSeason with teams sitting out every week", () => {
  it("schedules 10 teams on 2 times x 2 courts: 4 games and 2 byes a week, byes spread out", () => {
    const names = teams(10);
    const r = solveSeason({ teams: names, weeks: 14, slots: 2, courts: 2, seed: 1, movesPerRule: 20_000 });
    const pairsSeen = new Map<string, number[]>();
    for (let w = 0; w < 14; w++) {
      const week = r.games.filter((g) => g.week === w);
      expect(week).toHaveLength(4);
      const playing = week.flatMap((g) => [g.home, g.away]);
      expect(new Set(playing).size).toBe(8);
      expect(new Set(week.map((g) => `${g.slot}/${g.court}`)).size).toBe(4);
      const out = r.byes.filter((b) => b.week === w).map((b) => b.team);
      expect(out.sort()).toEqual(names.filter((t) => !playing.includes(t)).sort());
      for (const g of week) {
        const key = [g.home, g.away].sort().join("|");
        pairsSeen.set(key, [...(pairsSeen.get(key) ?? []), w]);
      }
    }
    // 56 games: all 45 pairs once, then 11 rematches, and no pair meets twice before every pair has met once
    expect(pairsSeen.size).toBe(45);
    const firstRoundEnds = Math.max(...[...pairsSeen.values()].map((ws) => ws[0]));
    for (const ws of pairsSeen.values()) if (ws.length > 1) expect(ws[1]).toBeGreaterThanOrEqual(firstRoundEnds);
    // Byes: 28 over 10 teams, so 2 or 3 each, never back to back
    const byTeam = names.map((t) => r.byes.filter((b) => b.team === t).map((b) => b.week));
    for (const ws of byTeam) {
      expect([2, 3]).toContain(ws.length);
      for (let i = 1; i < ws.length; i++) expect(ws[i] - ws[i - 1]).toBeGreaterThan(1);
    }
    const score = (rule: string) => r.scores.find((s) => s.rule === rule)!.value;
    expect(score("bye_balance")).toBe(0);
    expect(score("bye_b2b")).toBe(0);
    expect(score("bye_halves")).toBe(0);
    expect(score("time_split")).toBe(0);
    expect(score("court_split")).toBe(0);
  }, 20_000);

  it("gives a team the bye it asked for", () => {
    const r = solveSeason({
      teams: teams(10),
      weeks: 14,
      slots: 2,
      courts: 2,
      requests: [{ team: "Team7", kind: "bye", week: 5 }],
      seed: 2,
      movesPerRule: 10_000,
    });
    expect(r.byes).toContainEqual({ week: 5, team: "Team7" });
  }, 20_000);
});

// A made-up league shaped like BVLA's: 8 teams, 2 times x 2 courts, 14 weeks, two week 1 lineups, a mirrored final week
const eight = teams(8);
const at = (slot: number, court: number, h: number, a: number): LineupGame => ({ slot, court, home: eight[h - 1], away: eight[a - 1] });
const league: SolverInput = {
  teams: eight,
  weeks: 14,
  slots: 2,
  courts: 2,
  firstWeek: [
    [at(0, 0, 1, 2), at(0, 1, 3, 4), at(1, 0, 5, 6), at(1, 1, 7, 8)],
    [at(0, 0, 1, 2), at(0, 1, 5, 6), at(1, 0, 3, 4), at(1, 1, 7, 8)],
  ],
  mirrorFinalWeek: true,
  keepApart: [["Team2", "Team3"]],
  seed: 1,
};
const noWorse = (after: SolverResult, before: SolverResult) =>
  expect(
    lexLess(
      before.scores.map((s) => s.value),
      after.scores.map((s) => s.value),
    ),
  ).toBe(false);
const hasGame = (r: SolverResult, g: SolvedGame) => expect(r.games).toContainEqual(g);

describe("solveSeason effort", () => {
  for (const { name, input } of shapes)
    it(`keeps the hard rules at low effort: ${name}`, () => {
      expectHardRules(input, solveSeason({ ...input, seed: 4, effort: "low" }));
    });
});

describe("solveSeason locked games", () => {
  it("keeps locked games on a full night", () => {
    const locked: SolvedGame[] = [
      { week: 1, slot: 1, court: 0, home: "Team1", away: "Team5" },
      { week: 4, slot: 0, court: 1, home: "Team3", away: "Team1" },
      { week: 8, slot: 1, court: 1, home: "Team6", away: "Team1" },
      { week: 8, slot: 0, court: 0, home: "Team7", away: "Team4" },
    ];
    const r = solveSeason({ ...league, effort: "low", locked });
    expectHardRules(league, r);
    locked.forEach((g) => hasGame(r, g));
  });

  it("keeps locked games with byes", () => {
    const input: SolverInput = { teams: teams(5), weeks: 10, slots: 1, courts: 2, seed: 3, movesPerRule: 4000 };
    const locked: SolvedGame[] = [{ week: 3, slot: 0, court: 1, home: "Team4", away: "Team2" }];
    const r = solveSeason({ ...input, locked });
    expectHardRules(input, r);
    hasGame(r, locked[0]);
  });

  it("fails when the locked games can't fit a round robin", () => {
    const locked: SolvedGame[] = [
      { week: 2, slot: 0, court: 0, home: "Team1", away: "Team5" },
      { week: 3, slot: 0, court: 0, home: "Team5", away: "Team1" },
    ];
    expect(() => solveSeason({ ...league, effort: "low", locked })).toThrow(/locked game/);
  });

  it("rejects locks it can't take", () => {
    const one = (g: Partial<SolvedGame>) => [{ week: 2, slot: 0, court: 0, home: "Team1", away: "Team5", ...g }];
    expect(() => solveSeason({ ...league, locked: one({ week: 0 }) })).toThrow(/lineups/);
    expect(() => solveSeason({ ...league, locked: one({ week: 13 }) })).toThrow(/mirrors week 1/);
    expect(() => solveSeason({ ...league, locked: one({ court: 2 }) })).toThrow(/isn't on the schedule/);
    expect(() => solveSeason({ ...league, locked: [...one({}), ...one({ home: "Team6", court: 1 })] })).toThrow(/share a team/);
  });
});

describe("solveSeason improving a schedule", () => {
  it("is never worse, and keeps the league's rules", () => {
    let r = solveSeason({ ...league, effort: "low" });
    for (const seed of [2, 3]) {
      const next = solveSeason({ ...league, seed, effort: "low", current: r.games });
      expectHardRules(league, next);
      noWorse(next, r);
      expect([0, 1]).toContain(next.firstWeekLayout);
      r = next;
    }
  }, 30_000);

  it("keeps locked games", () => {
    const r = solveSeason({ ...league, effort: "low" });
    const locked = r.games.filter((g) => g.week === 3 || (g.week === 9 && g.slot === 1));
    const next = solveSeason({ ...league, seed: 5, effort: "low", current: r.games, locked });
    noWorse(next, r);
    locked.forEach((g) => hasGame(next, g));
  });

  it("works with byes", () => {
    const input: SolverInput = { teams: teams(7), weeks: 9, slots: 2, courts: 2, seed: 1, movesPerRule: 3000 };
    const r = solveSeason(input);
    const next = solveSeason({ ...input, seed: 2, current: r.games });
    expectHardRules(input, next);
    noWorse(next, r);
  });

  it("works with byes and a mirrored final week", () => {
    const input: SolverInput = { teams: teams(7), weeks: 14, slots: 2, courts: 2, mirrorFinalWeek: true, seed: 1, effort: "low" };
    const r = solveSeason(input);
    const next = solveSeason({ ...input, seed: 2, current: r.games });
    expectHardRules(input, next);
    noWorse(next, r);
  });

  it("works when teams sit out every week, on both sides of the week one round robin ends and the next starts", () => {
    const names = teams(10);
    const input: SolverInput = { teams: names, weeks: 14, slots: 2, courts: 2, seed: 1, effort: "low" };
    const r = solveSeason(input);
    for (const seed of [2, 3]) {
      const next = solveSeason({ ...input, seed, current: r.games });
      noWorse(next, r);
      const met = new Map<string, number>();
      for (const g of next.games) met.set(pairKey(g.home, g.away), (met.get(pairKey(g.home, g.away)) ?? 0) + 1);
      expect([met.size, Math.max(...met.values())]).toEqual([45, 2]);
      for (let w = 0; w < 14; w++) {
        const week = next.games.filter((g) => g.week === w);
        expect(new Set(week.flatMap((g) => [g.home, g.away])).size).toBe(8);
        expect(new Set(week.map((g) => `${g.slot}/${g.court}`)).size).toBe(4);
      }
    }
  }, 20_000);

  it("rejects locked games the schedule doesn't have", () => {
    const r = solveSeason({ ...league, effort: "low" });
    const g = r.games.find((x) => x.week === 3)!;
    const locked = [{ ...g, slot: 1 - g.slot }];
    expect(() => solveSeason({ ...league, current: r.games, locked })).toThrow(/locked game isn't where/);
  });

  it("rejects a schedule that breaks the round robin", () => {
    const r = solveSeason({ ...league, effort: "low" });
    // Week 3 replays week 2's games
    const games = r.games.filter((g) => g.week !== 2).concat(r.games.filter((g) => g.week === 1).map((g) => ({ ...g, week: 2 })));
    expect(() => solveSeason({ ...league, current: games })).toThrow(/repeats a game/);
    expect(() => solveSeason({ ...league, current: r.games.slice(1) })).toThrow(/4 games every week/);
  });
});
