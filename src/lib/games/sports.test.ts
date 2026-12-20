import { describe, expect, it } from "vitest";
import { SPORTS, sportOf, tiebreakerHelp, tiebreakerLabel, tiebreakersFor } from "./sports";
import { standings, TIEBREAKERS, type StandingsMatch } from "./standings";

describe("sports", () => {
  it("has unique keys, and every default tiebreaker is one the sport offers", () => {
    expect(new Set(SPORTS.map((s) => s.key)).size).toBe(SPORTS.length);
    for (const s of SPORTS) {
      expect(s.tiebreakers.length).toBeGreaterThan(0);
      for (const t of s.tiebreakers) expect(tiebreakersFor(s)).toContain(t);
      for (const t of tiebreakersFor(s)) expect(TIEBREAKERS).toContain(t);
      // Score sports play one "set"; only they can tie
      if (s.scoring === "score") expect(s.format).toEqual({ kind: "fixed", sets: 1, ties: s.ties });
      else expect(s.ties).toBe(false);
    }
  });

  it("lists sports alphabetically, with one volleyball", () => {
    const labels = SPORTS.map((s) => s.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
    expect(sportOf("beach-volleyball").key).toBe("volleyball");
  });

  it("falls back to volleyball for an unknown sport", () => {
    expect(sportOf("quidditch").key).toBe("volleyball");
    expect(sportOf(null).key).toBe("volleyball");
  });

  it("names tiebreakers in the sport's words, with an explanation for each", () => {
    const soccer = sportOf("soccer");
    expect(tiebreakerLabel("point_diff", soccer)).toBe("Goal difference");
    expect(tiebreakerLabel("points_for", soccer)).toBe("Goals scored");
    expect(tiebreakerLabel("point_diff", sportOf("softball"))).toBe("Run difference");
    expect(tiebreakerLabel("set_pct", sportOf("pickleball"))).toBe("Game win %");
    expect(tiebreakerLabel("match_pct", sportOf("volleyball"))).toBe("Match win %");
    expect(tiebreakerLabel("match_pct", sportOf("basketball"))).toBe("Win %");
    expect(tiebreakersFor(soccer)).toContain("standings_points");
    expect(tiebreakersFor(sportOf("basketball"))).not.toContain("standings_points");
    expect(tiebreakersFor(sportOf("basketball"))).not.toContain("set_pct");
    for (const s of SPORTS) for (const t of tiebreakersFor(s)) expect(tiebreakerHelp(t, s).length).toBeGreaterThan(10);
  });
});

const game = (home: string, away: string, h: number, a: number): StandingsMatch => ({
  home,
  away,
  status: "final",
  format: { kind: "fixed", sets: 1, ties: true },
  sets: [{ home: h, away: a }],
});

describe("standings for one-score sports", () => {
  it("ranks by standings points, 3 for a win and 1 for a tie", () => {
    // Bobcats W-W-L (6 pts) and Otters W-T-T (5 pts) have the same win percentage (.667); points separate them
    const rows = standings(
      ["Otters", "Bobcats", "Cranes", "Dingos"],
      [
        game("Otters", "Bobcats", 1, 0),
        game("Otters", "Cranes", 1, 1),
        game("Otters", "Dingos", 2, 2),
        game("Bobcats", "Cranes", 2, 0),
        game("Bobcats", "Dingos", 3, 1),
      ],
      ["standings_points", "head_to_head", "point_diff"],
      "wins",
    );
    expect(rows[0].matchPct).toBe(rows[1].matchPct);
    expect(rows.slice(0, 2).map((r) => [r.team, r.decidedBy])).toEqual([
      ["Bobcats", "standings_points"],
      ["Otters", "standings_points"],
    ]);
  });

  it("breaks a tie on wins with head-to-head wins, then goals scored", () => {
    const rows = standings(
      ["Otters", "Herons"],
      [game("Otters", "Herons", 1, 0), game("Herons", "Otters", 5, 0)],
      ["match_pct", "head_to_head", "points_for"],
      "wins",
    );
    // 1-1 each and 1-1 head to head: goals scored decides (Herons 5, Otters 1)
    expect(rows.map((r) => [r.team, r.decidedBy])).toEqual([
      ["Herons", "points_for"],
      ["Otters", null],
    ]);
  });
});
