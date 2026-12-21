/**
 * Glue between a playoff config and the database: the payload for save_season_playoffs (brackets and placeholder
 * games with sources, feed pointers, dates, times and courts) and the standings fill_playoff_seeds needs. Pure.
 */
import { buildBrackets, feedsOf, type BracketMatch, type Source } from "./brackets";
import { placePlayoffGames, toBracketDefs, type DivisionTeams, type PlayoffConfig } from "./playoffs";
import { standings, type HeadToHead, type StandingsMatch, type Tiebreaker } from "./standings";

export interface BracketRow {
  key: string;
  name: string;
  kind: "single" | "double";
  best_of: number;
  third_place: boolean;
  grand_final_reset: boolean;
  entrants: unknown;
  division_id: string | null;
  sort_order: number;
}

export interface MatchRow {
  key: string;
  bracket: string;
  part: BracketMatch["part"];
  round: number;
  position: number;
  home_source: Source;
  away_source: Source;
  home_team_id: string | null;
  away_team_id: string | null;
  if_necessary: boolean;
  format: "fixed" | "best_of";
  sets: number;
  winner_to: string | null;
  winner_to_side: "home" | "away" | null;
  loser_to: string | null;
  loser_to_side: "home" | "away" | null;
  division_id: string | null;
  /** Null until the bracket's dates are picked */
  plays_on: string | null;
  time: string | null;
  court_id: string | null;
}

/** Brackets and placeholder games for a season: teams only where the config names one; the rest wait for "fill seeds". */
export function buildSeasonPlayoffs(
  config: PlayoffConfig,
  divisions: DivisionTeams[],
  courtIds: string[],
): { brackets: BracketRow[]; matches: MatchRow[] } {
  const defs = toBracketDefs(config, divisions);
  const built = buildBrackets(defs);
  const feeds = feedsOf(built);
  const byDef = new Map(defs.map((d) => [d.key, d]));
  const placed = new Map<string, { date: string; startsAt: string; court: number }>();
  for (const b of config) {
    const keys = new Set(defs.filter((d) => d.config === b.key).map((d) => d.key));
    const games = built.filter((m) => keys.has(m.bracket));
    // A bracket without dates yet still gets its games; they're placed once its dates are picked
    if (games.length && b.schedule.dates.length) {
      const { dates, startTime, minutesPerSet } = b.schedule;
      for (const [k, v] of placePlayoffGames(games, { dates, startTime, minutesPerSet, courts: courtIds.length || 1 })) placed.set(k, v);
    }
  }
  const team = (s: Source) => (s.kind === "team" ? s.team : null);
  const matches = built.map((m): MatchRow => {
    const f = feeds.get(m.key)!;
    const at = placed.get(m.key);
    return {
      key: m.key,
      bracket: m.bracket,
      part: m.part,
      round: m.round,
      position: m.position,
      home_source: m.home,
      away_source: m.away,
      home_team_id: team(m.home),
      away_team_id: team(m.away),
      if_necessary: !!m.ifNecessary,
      format: m.format.kind,
      sets: m.format.sets,
      winner_to: f.winnerTo?.match ?? null,
      winner_to_side: f.winnerTo?.side ?? null,
      loser_to: f.loserTo?.match ?? null,
      loser_to_side: f.loserTo?.side ?? null,
      division_id: byDef.get(m.bracket)?.division ?? null,
      plays_on: at?.date ?? null,
      time: at?.startsAt ?? null,
      court_id: at && courtIds.length ? courtIds[at.court % courtIds.length] : null,
    };
  });
  const brackets = defs.map(
    (d, i): BracketRow => ({
      key: d.key,
      name: d.name,
      kind: d.kind,
      best_of: 1,
      third_place: !!d.thirdPlace,
      grand_final_reset: !!d.grandFinalReset,
      entrants: d.entrants,
      division_id: d.division ?? null,
      sort_order: i,
    }),
  );
  return { brackets, matches };
}

export interface PlayedMatch {
  home_team_id: string;
  away_team_id: string;
  status: "final" | "forfeit";
  format: "fixed" | "best_of";
  sets: number;
  winner_team_id: string | null;
  match_sets: { home_points: number; away_points: number }[];
}

/** Match rows as standings() reads them. */
export function standingsMatches(played: PlayedMatch[], ties: boolean): StandingsMatch[] {
  return played.map(
    (m): StandingsMatch => ({
      home: m.home_team_id,
      away: m.away_team_id,
      status: m.status,
      format: { kind: m.format, sets: m.sets, ...(ties && { ties }) },
      sets: m.match_sets.map((s) => ({ home: s.home_points, away: s.away_points })),
      ...(m.status === "forfeit" && { forfeitWinner: m.winner_team_id === m.home_team_id ? "home" : "away" }),
    }),
  );
}

/** Final regular-season standings, as team ids best first: all teams together and each division on its own. */
export function seedStandings(
  teams: { id: string; division_id: string | null }[],
  played: PlayedMatch[],
  tiebreakers: Tiebreaker[],
  headToHead: HeadToHead,
  ties: boolean,
): { all: string[]; byDivision: Record<string, string[]> } {
  const games = standingsMatches(played, ties);
  const order = (ids: string[]) => standings(ids, games, tiebreakers, headToHead).map((r) => r.team);
  const byDivision: Record<string, string[]> = {};
  for (const d of new Set(teams.map((t) => t.division_id).filter((d): d is string => !!d))) {
    byDivision[d] = order(teams.filter((t) => t.division_id === d).map((t) => t.id));
  }
  return { all: order(teams.map((t) => t.id)), byDivision };
}
