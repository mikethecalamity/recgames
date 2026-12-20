/**
 * The sports a league can play, and the rules that follow from each: how a game is scored, whether it can end in a
 * tie, which tiebreakers make sense, and the words for points. One table, so the settings page, the standings and the
 * score entry all agree. Pure.
 *
 * Two ways to score:
 * - sets: a match is sets (or games), each with points (volleyball, pickleball, tennis…). The league picks the regular
 *   season match format: every set counts (BVLA: 3 sets a night) or best of N. Playoff brackets set their own.
 * - score: one final score per game (basketball, soccer, softball…). Stored as a match of one "set".
 */
import type { MatchFormat } from "./sets";
import type { Tiebreaker } from "./standings";

export type Scoring = "sets" | "score";

export interface Sport {
  key: string;
  label: string;
  scoring: Scoring;
  /** A regular-season game can end tied (score sports only) */
  ties: boolean;
  /** What a set is called ("Set", "Game") — sets sports only */
  set: string;
  /** What a point is called, plural ("Points", "Goals", "Runs") */
  points: string;
  /** Regular-season match format the league starts with */
  format: MatchFormat;
  /** Tiebreakers the league starts with, in order */
  tiebreakers: Tiebreaker[];
}

const setSport = (key: string, label: string, set: string, format: MatchFormat, tiebreakers: Tiebreaker[]): Sport => ({
  key,
  label,
  scoring: "sets",
  ties: false,
  set,
  points: "Points",
  format,
  tiebreakers,
});

const scoreSport = (key: string, label: string, points: string, ties: boolean): Sport => ({
  key,
  label,
  scoring: "score",
  ties,
  set: "Game",
  points,
  format: { kind: "fixed", sets: 1, ties },
  tiebreakers: ties ? ["standings_points", "head_to_head", "point_diff", "points_for"] : ["match_pct", "head_to_head", "point_diff"],
});

const bestOf3: MatchFormat = { kind: "best_of", sets: 3 };

export const SPORTS: Sport[] = [
  setSport("volleyball", "Volleyball", "Set", { kind: "fixed", sets: 3 }, ["set_pct", "head_to_head", "point_pct"]),
  setSport("beach-volleyball", "Beach volleyball", "Set", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_pct"]),
  setSport("pickleball", "Pickleball", "Game", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  setSport("tennis", "Tennis", "Set", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_pct"]),
  setSport("badminton", "Badminton", "Game", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  setSport("table-tennis", "Table tennis", "Game", { kind: "best_of", sets: 5 }, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  setSport("dodgeball", "Dodgeball", "Game", { kind: "fixed", sets: 3 }, ["set_pct", "head_to_head", "match_pct"]),
  setSport("cornhole", "Cornhole", "Game", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  scoreSport("basketball", "Basketball", "Points", false),
  scoreSport("soccer", "Soccer", "Goals", true),
  scoreSport("softball", "Softball", "Runs", false),
  scoreSport("baseball", "Baseball", "Runs", false),
  scoreSport("kickball", "Kickball", "Runs", false),
  scoreSport("flag-football", "Flag football", "Points", false),
  scoreSport("hockey", "Hockey", "Goals", true),
  scoreSport("ultimate", "Ultimate", "Points", false),
  scoreSport("lacrosse", "Lacrosse", "Goals", true),
];

export const DEFAULT_SPORT = "volleyball";

/** The sport for a league's stored key; unknown keys (an older free-text sport) play as volleyball. */
export function sportOf(key: string | null | undefined): Sport {
  return SPORTS.find((s) => s.key === key) ?? SPORTS.find((s) => s.key === DEFAULT_SPORT)!;
}

/** Tiebreakers that make sense for a sport, in the order the settings page offers them. */
export function tiebreakersFor(sport: Sport): Tiebreaker[] {
  if (sport.scoring === "sets") return ["set_pct", "match_pct", "head_to_head", "point_pct", "point_diff", "sets_won"];
  return [...(sport.ties ? (["standings_points"] as const) : []), "match_pct", "head_to_head", "point_diff", "points_for", "point_pct"];
}

/** Short name of a tiebreaker in this sport's words ("Goal difference" for soccer). */
export function tiebreakerLabel(t: Tiebreaker, sport: Sport): string {
  const pts = sport.points; // "Points", "Goals", "Runs"
  const pt = pts.replace(/s$/, "").toLowerCase(); // "point", "goal", "run"
  switch (t) {
    case "set_pct":
      return `${sport.set} percentage`;
    case "match_pct":
      return sport.scoring === "sets" ? "Match record" : "Win percentage";
    case "head_to_head":
      return "Head-to-head";
    case "point_pct":
      return `${pt[0].toUpperCase()}${pt.slice(1)} percentage`;
    case "point_diff":
      return `${pt[0].toUpperCase()}${pt.slice(1)} difference`;
    case "sets_won":
      return `${sport.set}s won`;
    case "standings_points":
      return "Standings points";
    case "points_for":
      return `${pts} scored`;
  }
}

/** One or two plain sentences for the ⓘ next to a tiebreaker. */
export function tiebreakerHelp(t: Tiebreaker, sport: Sport): string {
  const pts = sport.points.toLowerCase();
  const sets = `${sport.set.toLowerCase()}s`;
  switch (t) {
    case "set_pct":
      return `${sport.set}s won divided by ${sets} played. A team that wins 8 of 12 ${sets} has .667.`;
    case "match_pct":
      return sport.ties
        ? "Wins divided by games played, with a tie counting as half a win."
        : `Wins divided by ${sport.scoring === "sets" ? "matches" : "games"} played.`;
    case "head_to_head":
      return sport.scoring === "sets"
        ? `Only the games between the tied teams count: whoever won more of the ${sets} they played each other ranks higher.`
        : "Only the games between the tied teams count: whoever won more of them ranks higher.";
    case "point_pct":
      return `${sport.points} scored divided by all ${pts} in the team's games (scored plus allowed).`;
    case "point_diff":
      return `${sport.points} scored minus ${pts} allowed, over the season.`;
    case "sets_won":
      return `The total number of ${sets} won.`;
    case "standings_points":
      return "3 for a win, 1 for a tie, 0 for a loss.";
    case "points_for":
      return `The total number of ${pts} scored. Rewards the teams that score more.`;
  }
}
