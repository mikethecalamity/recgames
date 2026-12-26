import { describe, expect, it } from "vitest";
import { forfeitSummary, summarizeSets, type MatchFormat } from "./sets";
import { formatPct, standings, streakText, type StandingsMatch } from "./standings";

const fixed3: MatchFormat = { kind: "fixed", sets: 3 };
const bo3: MatchFormat = { kind: "best_of", sets: 3 };
const bo5: MatchFormat = { kind: "best_of", sets: 5 };
const vb = { to: 25, lastTo: [15], winBy: 2 };

it("lists teams level on everything in the order given (by name), as before any game is played", () => {
  const rows = standings(["zeta-id", "alpha-id", "mid-id"], []);
  expect(rows.map((r) => [r.team, r.rank])).toEqual([
    ["zeta-id", 1],
    ["alpha-id", 1],
    ["mid-id", 1],
  ]);
});

describe("summarizeSets", () => {
  it("counts every set in a fixed three-set night", () => {
    const s = summarizeSets(
      [
        { home: 25, away: 20 },
        { home: 22, away: 25 },
        { home: 25, away: 23 },
      ],
      fixed3,
    );
    expect(s).toMatchObject({ homeSets: 2, awaySets: 1, homePoints: 72, awayPoints: 68, winner: "home", complete: true, errors: [] });
  });

  it("isn't complete until all fixed sets are in", () => {
    const s = summarizeSets([{ home: 25, away: 20 }], fixed3);
    expect(s.complete).toBe(false);
    expect(s.winner).toBeNull();
  });

  it("ends a best of 3 at two sets, and refuses a set after it's won", () => {
    expect(
      summarizeSets(
        [
          { home: 25, away: 10 },
          { home: 25, away: 12 },
        ],
        bo3,
      ),
    ).toMatchObject({ complete: true, winner: "home" });
    const extra = summarizeSets(
      [
        { home: 25, away: 10 },
        { home: 25, away: 12 },
        { home: 10, away: 15 },
      ],
      bo3,
    );
    expect(extra.errors).toEqual(["Set 3 was played after the match was already won."]);
    expect(extra.complete).toBe(false);
  });

  it("goes the distance in a best of 5", () => {
    const s = summarizeSets(
      [
        { home: 25, away: 20 },
        { home: 20, away: 25 },
        { home: 25, away: 20 },
        { home: 20, away: 25 },
        { home: 13, away: 15 },
      ],
      bo5,
      vb,
    );
    expect(s).toMatchObject({ homeSets: 2, awaySets: 3, winner: "away", complete: true, warnings: [] });
  });

  it("refuses tied sets, negative and fractional points, and too many sets", () => {
    expect(summarizeSets([{ home: 20, away: 20 }], fixed3).errors).toEqual(["Set 1 can't be a tie."]);
    expect(summarizeSets([{ home: -1, away: 25 }], fixed3).errors).toHaveLength(1);
    expect(summarizeSets([{ home: 2.5, away: 25 }], fixed3).errors).toHaveLength(1);
    expect(summarizeSets(Array(4).fill({ home: 25, away: 1 }), fixed3).errors).toContain("This match has at most 3 sets.");
    expect(summarizeSets([], { kind: "best_of", sets: 4 }).errors).toEqual(["Best of needs an odd number of sets."]);
  });

  it("allows a draw in one-score sports when the league says so", () => {
    const s = summarizeSets([{ home: 2, away: 2 }], { kind: "fixed", sets: 1, ties: true });
    expect(s).toMatchObject({ complete: true, winner: null, errors: [] });
  });

  it("warns about scores that break volleyball scoring", () => {
    const s = summarizeSets(
      [
        { home: 25, away: 24 },
        { home: 21, away: 18 },
        { home: 15, away: 10 },
      ],
      fixed3,
      vb,
    );
    expect(s.warnings).toEqual(["Set 1: won by 1, not 2.", "Set 2: the winner has 21, short of 25."]);
    expect(s.complete).toBe(true);
  });

  it("scores a forfeit as all the sets it needed", () => {
    expect(forfeitSummary("away", fixed3)).toMatchObject({ homeSets: 0, awaySets: 3, winner: "away" });
    expect(forfeitSummary("home", bo5)).toMatchObject({ homeSets: 3, awaySets: 0 });
  });
});

const g = (home: string, away: string, ...sets: [number, number][]): StandingsMatch => ({
  home,
  away,
  status: "final",
  format: { kind: "fixed", sets: sets.length },
  sets: sets.map(([h, a]) => ({ home: h, away: a })),
});

describe("standings", () => {
  it("ranks by set percentage first", () => {
    const rows = standings(
      ["Otters", "Herons", "Badgers"],
      [
        g("Otters", "Herons", [25, 20], [25, 20], [25, 20]),
        g("Herons", "Badgers", [25, 20], [20, 25], [25, 20]),
        g("Badgers", "Otters", [25, 20], [20, 25], [20, 25]),
      ],
    );
    expect(rows.map((r) => r.team)).toEqual(["Otters", "Herons", "Badgers"]);
    expect(rows[0]).toMatchObject({ played: 2, wins: 2, setsWon: 5, setsLost: 1, rank: 1, decidedBy: "set_pct" });
    expect(formatPct(rows[0].setPct)).toBe(".833");
    expect(formatPct(1)).toBe("1.000");
  });

  it("breaks a two-way tie on set percentage with head-to-head", () => {
    // Herons and Badgers both 4-2 in sets; Badgers won their meeting 2-1
    const rows = standings(
      ["Herons", "Badgers", "Foxes"],
      [
        g("Herons", "Badgers", [20, 25], [25, 20], [20, 25]),
        g("Herons", "Foxes", [25, 20], [25, 20], [25, 20]),
        g("Badgers", "Foxes", [25, 20], [20, 25], [25, 20]),
      ],
    );
    const herons = rows.find((r) => r.team === "Herons")!;
    const badgers = rows.find((r) => r.team === "Badgers")!;
    expect(herons.setPct).toBe(badgers.setPct);
    expect(rows.map((r) => r.team).indexOf("Badgers")).toBeLessThan(rows.map((r) => r.team).indexOf("Herons"));
    expect(badgers.decidedBy).toBe("head_to_head");
  });

  it("goes to point percentage when head-to-head is level", () => {
    const rows = standings(["Moose", "Lynx"], [g("Moose", "Lynx", [25, 10], [20, 25]), g("Lynx", "Moose", [25, 23], [20, 25])]);
    expect(rows.map((r) => r.team)).toEqual(["Moose", "Lynx"]);
    expect(rows[0].decidedBy).toBe("point_pct");
  });

  it("restarts with the smaller group after a three-way split", () => {
    // Three teams 2-2 in sets in a circle; head-to-head among all three is level, then points decide
    const rows = standings(
      ["A", "B", "C"],
      [g("A", "B", [25, 10], [20, 25]), g("B", "C", [25, 23], [20, 25]), g("C", "A", [25, 24], [10, 25])],
    );
    expect(rows.map((r) => r.decidedBy)).toEqual(["point_pct", "point_pct", null]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3]);
  });

  it("shares a rank when teams are level on everything", () => {
    const rows = standings(["Owls", "Voles", "Wrens"], [g("Owls", "Voles", [25, 20], [20, 25])]);
    expect(rows.map((r) => [r.team, r.rank, r.tied])).toEqual([
      ["Owls", 1, true],
      ["Voles", 1, true],
      ["Wrens", 3, false],
    ]);
  });

  it("follows the league's own order, and skips unfinished games", () => {
    const matches = [
      g("Otters", "Herons", [25, 0], [0, 25], [0, 25]),
      g("Otters", "Foxes", [25, 23]),
      { ...g("Herons", "Foxes", [25, 1]), format: { kind: "fixed" as const, sets: 3 } }, // only 1 of 3 sets in
    ];
    // Points: Herons +25, Foxes -2, Otters -23
    const byPoints = standings(["Otters", "Herons", "Foxes"], matches, ["point_diff"]);
    expect(byPoints.map((r) => r.team)).toEqual(["Herons", "Foxes", "Otters"]);
    expect(byPoints.find((r) => r.team === "Foxes")!.played).toBe(1);
    const byWins = standings(["Otters", "Herons", "Foxes"], matches, ["match_pct"]);
    expect(byWins[0]).toMatchObject({ team: "Herons", wins: 1, losses: 0 });
  });

  it("counts forfeits as a win and every set", () => {
    const rows = standings(
      ["Otters", "Herons"],
      [{ home: "Otters", away: "Herons", status: "forfeit", forfeitWinner: "away", format: fixed3, sets: [] }],
    );
    expect(rows[0]).toMatchObject({ team: "Herons", wins: 1, setsWon: 3, pointsFor: 0 });
  });
});

describe("streakText", () => {
  it("counts the latest run of wins or losses", () => {
    expect(streakText(["L", "W", "W", "W"])).toBe("3-win streak");
    expect(streakText(["L", "L"])).toBe("2-loss streak");
  });
  it("needs two in a row, and a tie ends it", () => {
    for (const r of [[], ["W"], ["L", "W"], ["W", "W", "T"]] as ("W" | "L" | "T")[][]) expect(streakText(r)).toBeNull();
  });
});
