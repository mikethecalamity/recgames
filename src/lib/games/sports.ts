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
import type { StandingsColumn, Tiebreaker } from "./standings";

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
  /** The parts a single-score game is played in: "Inning", and how many there usually are */
  period?: { word: string; count: number };
  /** Regular-season match format the league starts with */
  format: MatchFormat;
  /** Tiebreakers the league starts with, in order */
  tiebreakers: Tiebreaker[];
  /** Standings columns the league starts with, in order */
  columns: StandingsColumn[];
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
  columns: ["match_wins", "match_losses", "set_wins", "set_losses", "set_pct", "points_for", "points_against", "point_pct"],
});

const scoreSport = (key: string, label: string, points: string, ties: boolean, word: string, count: number): Sport => ({
  key,
  label,
  scoring: "score",
  period: { word, count },
  ties,
  set: "Game",
  points,
  format: { kind: "fixed", sets: 1, ties },
  tiebreakers: ties ? ["standings_points", "head_to_head", "point_diff", "points_for"] : ["match_pct", "head_to_head", "point_diff"],
  columns: [
    "match_wins",
    "match_losses",
    ...(ties ? (["ties", "standings_points"] as const) : (["match_pct"] as const)),
    "points_for",
    "points_against",
    "point_diff",
  ],
});

const bestOf3: MatchFormat = { kind: "best_of", sets: 3 };

export const SPORTS: Sport[] = [
  setSport("volleyball", "Volleyball", "Set", { kind: "fixed", sets: 3 }, ["set_pct", "head_to_head", "point_pct"]),
  setSport("pickleball", "Pickleball", "Game", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  setSport("tennis", "Tennis", "Set", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_pct"]),
  setSport("badminton", "Badminton", "Game", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  setSport("table-tennis", "Table tennis", "Game", { kind: "best_of", sets: 5 }, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  setSport("dodgeball", "Dodgeball", "Game", { kind: "fixed", sets: 3 }, ["set_pct", "head_to_head", "match_pct"]),
  setSport("cornhole", "Cornhole", "Game", bestOf3, ["match_pct", "head_to_head", "set_pct", "point_diff"]),
  scoreSport("basketball", "Basketball", "Points", false, "Quarter", 4),
  scoreSport("soccer", "Soccer", "Goals", true, "Half", 2),
  scoreSport("softball", "Softball", "Runs", false, "Inning", 7),
  scoreSport("baseball", "Baseball", "Runs", false, "Inning", 9),
  scoreSport("kickball", "Kickball", "Runs", false, "Inning", 7),
  scoreSport("flag-football", "Flag football", "Points", false, "Half", 2),
  scoreSport("hockey", "Hockey", "Goals", true, "Period", 3),
  scoreSport("ultimate", "Ultimate", "Points", false, "Half", 2),
  scoreSport("lacrosse", "Lacrosse", "Goals", true, "Quarter", 4),
];

// Alphabetical, as the settings page lists them
SPORTS.sort((a, b) => a.label.localeCompare(b.label));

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

/** Standings columns that make sense for a sport, in the order the settings page offers them. */
export function columnsFor(sport: Sport): StandingsColumn[] {
  const results: StandingsColumn[] = ["played", "match_wins", "match_losses", ...(sport.ties ? (["ties"] as const) : []), "match_pct"];
  const sets: StandingsColumn[] = sport.scoring === "sets" ? ["set_wins", "set_losses", "set_pct"] : [];
  const points: StandingsColumn[] = ["points_for", "points_against", "point_diff", "point_pct"];
  return [...results, ...sets, ...points, ...(sport.ties ? (["standings_points"] as const) : [])];
}

/** The columns to show: the season's, else the league's, else the sport's. Any that don't fit the sport are dropped. */
export function standingsColumns(
  sport: Sport,
  season: string[] | null | undefined,
  league: string[] | null | undefined,
): StandingsColumn[] {
  const allowed: string[] = columnsFor(sport);
  for (const picked of [season, league]) {
    const fits = (picked ?? []).filter((c): c is StandingsColumn => allowed.includes(c));
    if (fits.length) return fits;
  }
  return sport.columns;
}

/** A column's full name (the tiebreaker's words where it is one) and its short table heading. */
export function columnLabel(c: StandingsColumn, sport: Sport): { label: string; short: string } {
  const match = sport.scoring === "sets";
  const pts = sport.points; // "Points", "Goals", "Runs"
  const p = pts[0]; // P, G, R
  const s = sport.set[0]; // S(et), G(ame)
  const of = (t: Tiebreaker, short: string) => ({ label: tiebreakerLabel(t, sport), short });
  switch (c) {
    case "played":
      return { label: match ? "Matches played" : "Games played", short: match ? "MP" : "GP" };
    case "match_wins":
      return { label: match ? "Match wins" : "Wins", short: "W" };
    case "match_losses":
      return { label: match ? "Match losses" : "Losses", short: "L" };
    case "ties":
      return { label: "Ties", short: "T" };
    case "match_pct":
      return of("match_pct", "Win %");
    case "set_wins":
      return of("sets_won", `${s}W`);
    case "set_losses":
      return { label: `${sport.set}s lost`, short: `${s}L` };
    case "set_pct":
      return of("set_pct", `${sport.set} %`);
    case "points_for":
      return of("points_for", `${p}F`);
    case "points_against":
      return { label: `${pts} allowed`, short: `${p}A` };
    case "point_diff":
      return of("point_diff", "Diff");
    case "point_pct":
      return of("point_pct", `${pts.replace(/s$/, "")} %`);
    case "standings_points":
      return of("standings_points", "Pts");
  }
}

/** Short name of a tiebreaker in this sport's words ("Goal difference" for soccer). */
export function tiebreakerLabel(t: Tiebreaker, sport: Sport): string {
  const pts = sport.points; // "Points", "Goals", "Runs"
  const pt = pts.replace(/s$/, "").toLowerCase(); // "point", "goal", "run"
  switch (t) {
    case "set_pct":
      return `${sport.set} win %`;
    case "match_pct":
      return sport.scoring === "sets" ? "Match win %" : "Win %";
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
