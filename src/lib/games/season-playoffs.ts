/**
 * Glue between a playoff config and the database: the payload for save_season_playoffs (brackets and placeholder
 * games with sources, feed pointers, dates, times and courts) and the standings fill_playoff_seeds needs. Pure.
 */
import { buildBrackets, feedsOf, type BracketMatch, type Source } from "./brackets";
import { placePlayoffGames, toBracketDefs, type PlayoffConfig } from "./playoffs";
import { standings, type HeadToHead, type StandingsMatch, type Tiebreaker } from "./standings";

export interface BracketRow {
  key: string;
  name: string;
  kind: "single" | "double";
  best_of: number;
  third_place: boolean;
  grand_final_reset: boolean;
  entrants: unknown;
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
  /** Null until the bracket's dates are picked */
  plays_on: string | null;
  time: string | null;
  court_id: string | null;
}

/** Brackets and placeholder games for a season: teams only where the config names one; the rest wait for "fill seeds". */
export function buildSeasonPlayoffs(config: PlayoffConfig, courtIds: string[]): { brackets: BracketRow[]; matches: MatchRow[] } {
  const defs = toBracketDefs(config);
  const built = buildBrackets(defs);
  const feeds = feedsOf(built);
  const placed = new Map<string, { date: string; startsAt: string; court: number }>();
  for (const b of config) {
    const games = built.filter((m) => m.bracket === b.key);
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

interface AnyMatch {
  bracket_id?: string | null;
  exhibition?: boolean;
  status: string;
  home_team_id: string | null;
  away_team_id: string | null;
}

/** The games the standings count: regular season, with a result, and not an exhibition. */
export const countedMatches = (rows: AnyMatch[]) =>
  rows.filter(
    (m) => !m.bracket_id && !m.exhibition && (m.status === "final" || m.status === "forfeit") && m.home_team_id && m.away_team_id,
  ) as unknown as PlayedMatch[];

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

/** Final regular-season standings, as team ids best first. */
export function seedStandings(
  teams: { id: string }[],
  played: PlayedMatch[],
  tiebreakers: Tiebreaker[],
  headToHead: HeadToHead,
  ties: boolean,
): string[] {
  const games = standingsMatches(played, ties);
  const ids = teams.map((t) => t.id);
  return standings(ids, games, tiebreakers, headToHead).map((r) => r.team);
}
