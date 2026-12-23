/**
 * Glue between a playoff config and the database: the payload for save_season_playoffs (brackets and placeholder
 * games with sources, feed pointers, dates, times and courts) and the standings fill_playoff_seeds needs. Pure.
 */
import { bracketMatch, buildBrackets, feedsOf, gameName, type BracketMatch, type BracketRow as GameRow, type Source } from "./brackets";
import { clock, weekday } from "./dates";
import { zonedInstant } from "./links";
import { gameMinutes } from "./refs";
import { shortNight } from "./scorecard-send";
import { minutesInto, placePlayoffGames, toBracketDefs, type PlacedMatch, type PlayoffConfig } from "./playoffs";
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
  // Brackets on one night share the courts
  const taken: { date: string; court: number; from: number; to: number }[] = [];
  for (const b of config) {
    const games = built.filter((m) => m.bracket === b.key);
    // A bracket without dates yet still gets its games; they're placed once its dates are picked
    if (games.length && b.schedule.dates.length) {
      try {
        for (const [k, v] of placePlayoffGames(games, { ...b.schedule, courts: courtIds.length || 1, taken })) placed.set(k, v);
      } catch (e) {
        throw new Error(`${b.name}: ${(e as Error).message}`);
      }
      for (const m of games) {
        const at = placed.get(m.key)!;
        const from = minutesInto(at.startsAt);
        taken.push({ date: at.date, court: at.court, from, to: from + b.schedule.minutesPerSet * m.format.sets });
      }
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

/** Playoff games as outOfOrder and doubleBooked take them. `names`: each bracket's, by key. */
export function placedMatches(
  rows: (GameRow & { starts_at: string | null; court_id: string | null; status?: string })[],
  config: PlayoffConfig,
  names: Map<string, string>,
): PlacedMatch[] {
  const all = rows.map(bracketMatch);
  return rows.map((r, i) => {
    const m = all[i];
    return {
      key: m.key,
      bracket: m.bracket,
      part: m.part,
      round: m.round,
      name: `${names.get(m.bracket) ?? "Playoffs"} · ${gameName(m, all)}`,
      // A cancelled game holds nothing up
      startsAt: r.status === "cancelled" ? null : r.starts_at,
      minutes: (config.find((b) => b.key === m.bracket)?.schedule.minutesPerSet ?? 30) * r.sets,
      court: r.court_id,
      home: m.home,
      away: m.away,
    };
  });
}

/** Games about to be saved, as if they were: `moved` ones stay where they were put, as save_season_playoffs leaves them. */
export function asSaved(
  matches: MatchRow[],
  timeZone: string,
  moved: { bracket_key: string; starts_at: string | null; court_id: string | null }[] = [],
) {
  return matches.map((m) => {
    const kept = moved.find((x) => x.bracket_key === m.key);
    return {
      bracket_key: m.key,
      part: m.part,
      bracket_round: m.round,
      position: m.position,
      home_source: m.home_source,
      away_source: m.away_source,
      if_necessary: m.if_necessary,
      format: m.format,
      sets: m.sets,
      starts_at: kept ? kept.starts_at : m.plays_on && m.time ? zonedInstant(m.plays_on, m.time, timeZone).toISOString() : null,
      court_id: kept ? kept.court_id : m.court_id,
    };
  });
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

/** When the regular season is over, in the league's own date and time, and as the playoff screens say it. */
export interface RegularEnd {
  date: string;
  time: string;
  text: string;
}

/**
 * The end of the last regular-season game (its start plus gameMinutes), or with no games yet, of the last night's last time.
 * Exhibitions, and games that are off, don't count. Null when there's nothing to go by.
 */
export function regularEnd(
  games: { starts_at: string | null; status: string; exhibition?: boolean }[],
  nights: string[],
  slots: { weekday: number | null; starts_at: string }[],
  timeZone: string,
): RegularEnd | null {
  const starts = games.flatMap((g) =>
    g.starts_at && !g.exhibition && g.status !== "cancelled" && g.status !== "postponed" ? Date.parse(g.starts_at) : [],
  );
  const night = [...nights].sort().at(-1);
  if (!starts.length && night) {
    const own = slots.filter((s) => s.weekday === weekday(night));
    const last = (own.length ? own : slots.filter((s) => s.weekday === null)).map((s) => s.starts_at.slice(0, 5)).sort();
    if (last.length) starts.push(zonedInstant(night, last.at(-1)!, timeZone).getTime());
  }
  if (!starts.length) return null;
  const end = new Date(Math.max(...starts) + gameMinutes(slots) * 60_000);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone }).format(end);
  const time = end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
  return { date, time, text: `Playoffs start after the last regular-season game, which ends about ${clock(time)} on ${shortNight(date)}.` };
}

export const beforeEnd = (date: string, time: string, end: RegularEnd | null | undefined) =>
  !!end && `${date} ${time}` < `${end.date} ${end.time}`;

/** Playoff games that start before the regular season is over, by game. */
export function tooEarly(games: PlacedMatch[], end: RegularEnd | null, timeZone: string): { key: string; text: string }[] {
  if (!end) return [];
  const over = zonedInstant(end.date, end.time, timeZone).getTime();
  return games.flatMap((g) => (g.startsAt && Date.parse(g.startsAt) < over ? [{ key: g.key, text: `${g.name}: ${end.text}` }] : []));
}
