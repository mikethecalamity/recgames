"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { logAdminAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import type { BracketRow, Source } from "@/lib/games/brackets";
import { isDate } from "@/lib/games/dates";
import { zonedInstant } from "@/lib/games/links";
import {
  doubleBooked,
  isTime,
  outOfOrder,
  parsePlayoffs,
  playoffsOutdated,
  seasonBrackets,
  type PlayoffConfig,
} from "@/lib/games/playoffs";
import {
  asSaved,
  buildSeasonPlayoffs,
  countedMatches,
  placedMatches,
  seedStandings,
  tooEarly,
  type MatchRow,
} from "@/lib/games/season-playoffs";
import { sportOf } from "@/lib/games/sports";
import type { Tiebreaker } from "@/lib/games/standings";
import { createClient } from "@/lib/supabase/server";
import { loadRegularEnd } from "./regular-end";
import { loadDivisions, type DivisionSeason } from "@/lib/divisions";
import { asCounted, divisionSizes, groups } from "@/lib/games/divisions";

// A season's playoffs. League admins only: the season is looked up by id, then its league is checked with
// requireLeagueAdmin; the database functions check it again and that every id belongs to this season.
type Result = { error?: string; message?: string };

async function adminOfSeason(seasonId: string) {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("*")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string; is_template?: boolean; divisions_on?: boolean; cross_division_counts?: boolean }>();
  if (!season) notFound();
  const admin = await requireLeagueAdmin(season.league_id);
  const { data: event } = await admin.supabase
    .from("events")
    .select("id, tiebreakers")
    .eq("season_id", season.id)
    .eq("league_id", admin.league.id)
    .maybeSingle<{ id: string; tiebreakers: string[] | null }>();
  if (!event) notFound();
  return { ...admin, season, event };
}

const fail = (e: { code?: string; message: string }, fallback: string): Result => ({
  error: e.code === "22023" || e.code === "55000" ? e.message : fallback,
});

type Db = Awaited<ReturnType<typeof createClient>>;

/** The brackets and games a setup makes, each game on its default date, time and venue. */
async function build(db: Db, season: DivisionSeason, eventId: string, setup: PlayoffConfig) {
  const [{ data: courts, error: courtsError }, { count: teamCount, error: teamsError }, divisions] = await Promise.all([
    db.from("event_courts").select("court_id").eq("event_id", eventId).is("weekday", null).order("sort_order").limit(200),
    db.from("teams").select("id", { count: "exact", head: true }).eq("season_id", season.id),
    loadDivisions(db, season).catch(() => undefined),
  ]);
  if (courtsError || teamsError || divisions === undefined) return { error: "Couldn't read the season. Try again." };
  try {
    // Before any team is in, every bracket is made; the season's own setup keeps the skipped ones
    const { config } = seasonBrackets(setup, teamCount ?? 0, divisionSizes(divisions));
    return {
      config,
      ...buildSeasonPlayoffs(
        config,
        (courts ?? []).map((c) => c.court_id as string),
      ),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

interface GameRow extends BracketRow {
  id: string;
  bracket_key: string;
  starts_at: string | null;
  court_id: string | null;
  result_status: string;
  status: string;
  /** Put where it is by hand (undefined until the column lands) */
  moved?: boolean;
}

/** The season's playoff games as they are; null when they couldn't be read. */
async function playoffGames(db: Db, eventId: string) {
  const { data } = await db
    .from("matches")
    .select("*")
    .eq("event_id", eventId)
    .not("bracket_id", "is", null)
    .limit(2000)
    .returns<GameRow[]>();
  return data;
}

/** The setup the season uses: its own, else the league's. */
async function currentSetup(db: Db, eventId: string, leagueId: string) {
  const [{ data: own }, { data: shared }] = await Promise.all([
    db.from("events").select("playoffs").eq("id", eventId).maybeSingle<{ playoffs: unknown }>(),
    db.from("leagues").select("playoffs").eq("id", leagueId).maybeSingle<{ playoffs: unknown }>(),
  ]);
  return own?.playoffs ?? shared?.playoffs ?? [];
}

/** Puts one playoff game on a date, time and venue. Refused when it's out of order (outOfOrder) or the venue is taken then. */
export async function movePlayoffGame(
  seasonId: string,
  gameId: string,
  to: { date: string; time: string; court: string | null },
): Promise<Result> {
  if (!isUuid(gameId) || (to?.court != null && !isUuid(to.court))) notFound();
  if (!isDate(to?.date) || !isTime(to?.time)) return { error: "Pick a date and a time." };
  return place(seasonId, (games) => {
    const game = games.find((g) => g.id === gameId);
    return game ? [{ game, plays_on: to.date, time: to.time, court_id: to.court, moved: true }] : [];
  });
}

/** Puts a game moved by hand, or every one, back where the settings place it. */
export async function resetPlayoffGames(seasonId: string, gameId: string | null): Promise<Result> {
  if (gameId !== null && !isUuid(gameId)) notFound();
  return place(seasonId, (games, usual) =>
    games
      .filter((g) => (gameId ? g.id === gameId : g.moved && g.result_status === "none" && ["scheduled", "postponed"].includes(g.status)))
      .flatMap((game) => {
        const at = usual.find((m) => m.key === game.bracket_key);
        return at ? [{ game, plays_on: at.plays_on, time: at.time, court_id: at.court_id, moved: false }] : [];
      }),
  );
}

interface Move {
  game: GameRow;
  plays_on: string | null;
  time: string | null;
  court_id: string | null;
  moved: boolean;
}

async function place(seasonId: string, pick: (games: GameRow[], usual: MatchRow[]) => Move[]): Promise<Result> {
  const { league, supabase, user, season, event } = await adminOfSeason(seasonId);
  const [setup, games] = await Promise.all([currentSetup(supabase, event.id, league.id), playoffGames(supabase, event.id)]);
  let own: PlayoffConfig;
  try {
    own = parsePlayoffs(setup);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const [built, end] = await Promise.all([
    build(supabase, season, event.id, own),
    loadRegularEnd(supabase, event.id, league.timezone).catch(() => undefined),
  ]);
  if ("error" in built) return built;
  if (end === undefined) return { error: "Couldn't read the schedule. Try again." };
  if (!games) return { error: "Couldn't read the playoff games. Try again." };
  const moves = pick(games, built.matches);
  if (!moves.length) return { error: "The playoffs changed since this was opened. Reload the page." };

  const after = games.map((g) => {
    const m = moves.find((x) => x.game === g);
    if (!m) return g;
    return {
      ...g,
      starts_at: m.plays_on && m.time ? zonedInstant(m.plays_on, m.time, league.timezone).toISOString() : null,
      court_id: m.court_id,
    };
  });
  const names = new Map(built.config.map((b) => [b.key, b.name]));
  const placed = placedMatches(after, built.config, names);
  const only = new Set(moves.map((m) => m.game.bracket_key));
  const [wrong] = [
    ...tooEarly(placed, end, league.timezone).filter((e) => only.has(e.key)),
    ...outOfOrder(placed, only),
    ...doubleBooked(placed, only),
  ];
  if (wrong) return { error: wrong.text };

  const { error } = await supabase.rpc("move_playoff_games", {
    p_event: event.id,
    p_moves: moves.map(({ game, ...to }) => ({ id: game.id, ...to })),
  });
  if (error) return error.code === "PGRST202" ? { error: "Almost ready: try again in a minute." } : fail(error, "Couldn't move the game.");
  refresh();
  await logAdminAction(league, user, moves[0].moved ? "playoff_game_moved" : "playoff_games_reset", {
    detail: { season: season.id, games: moves.length },
  });
  return {};
}

/**
 * Saves the season's playoffs (config = its own, or null for "same as the league") and rebuilds its brackets and
 * placeholder games, placed on the checked dates, in one database call. Refused once a playoff game has a score.
 */
export async function saveSeasonPlayoffs(seasonId: string, config: unknown): Promise<Result> {
  const { league, supabase, user, season, event } = await adminOfSeason(seasonId);
  const own = config !== null && config !== undefined;
  let cfg;
  try {
    if (own) cfg = parsePlayoffs(config);
    else {
      const { data } = await supabase.from("leagues").select("playoffs").eq("id", league.id).maybeSingle<{ playoffs: unknown }>();
      cfg = parsePlayoffs(data?.playoffs ?? []);
    }
  } catch (e) {
    return { error: (e as Error).message };
  }

  // A template only keeps the setup: it has no games
  if (season.is_template) {
    const { error } = await supabase
      .from("events")
      .update({ playoffs: own ? cfg : null })
      .eq("id", event.id);
    if (error) return { error: "Couldn't save the playoffs." };
    refresh();
    return {};
  }

  const [built, games, end] = await Promise.all([
    build(supabase, season, event.id, cfg),
    playoffGames(supabase, event.id),
    loadRegularEnd(supabase, event.id, league.timezone).catch(() => undefined),
  ]);
  if ("error" in built) return built;
  if (end === undefined) return { error: "Couldn't read the schedule. Try again." };
  if (!games) return { error: "Couldn't save the playoffs." };
  // Games moved by hand stay put while their bracket has the same games (save_season_playoffs)
  const keys = (list: { key: string }[]) =>
    list
      .map((x) => x.key)
      .sort()
      .join();
  const kept = built.brackets.filter((b) => {
    const mine = (key: string) => key.split(":")[0] === b.key;
    return (
      keys(built.matches.filter((m) => mine(m.key))) === keys(games.filter((g) => mine(g.bracket_key)).map((g) => ({ key: g.bracket_key })))
    );
  });
  const moved = games.filter((g) => g.moved && kept.some((b) => b.key === g.bracket_key.split(":")[0]));
  const names = new Map(built.brackets.map((b) => [b.key, b.name]));
  const placed = placedMatches(asSaved(built.matches, league.timezone, moved), built.config, names);
  // Two brackets on one night work around each other, so only a game moved by hand can be in the way
  const [wrong] = [
    ...tooEarly(placed, end, league.timezone),
    ...outOfOrder(placed),
    ...doubleBooked(placed, new Set(moved.map((g) => g.bracket_key))),
  ];
  if (wrong) return { error: `${wrong.text}${moved.length ? " If a game was moved by hand, move or reset it first." : ""}` };
  const { error } = await supabase.rpc("save_season_playoffs", {
    p_event: event.id,
    p_config: own ? cfg : null,
    p_brackets: built.brackets,
    p_matches: built.matches,
  });
  if (error) return fail(error, "Couldn't save the playoffs.");
  refresh();
  await logAdminAction(league, user, "season_playoffs_saved", {
    detail: { season: season.id, own, brackets: built.brackets.length, games: built.matches.length },
  });
  return {};
}

/** The bracket's id comes from the browser; the database functions check it's this season's and has no scores. */
const seedsFail = (e: { code?: string; message: string }, fallback: string): Result =>
  e.code === "PGRST202" ? { error: "Almost ready: try again in a minute." } : fail(e, fallback);

/** Puts one bracket's seed slots back to "Seed 1" and so on. */
export async function clearPlayoffSeeds(seasonId: string, bracketId: string): Promise<Result> {
  const { league, supabase, user, season, event } = await adminOfSeason(seasonId);
  if (!isUuid(bracketId)) notFound();
  const { data, error } = await supabase.rpc("clear_playoff_seeds", { p_event: event.id, p_bracket: bracketId });
  if (error) return seedsFail(error, "Couldn't clear the seeds.");
  refresh();
  await logAdminAction(league, user, "playoff_seeds_cleared", { detail: { season: season.id, bracket: bracketId, slots: data } });
  return {};
}

/**
 * Fills one bracket's seeds: once every regular-season game is played (or forfeited, cancelled or postponed for good), puts
 * the teams from the final standings into its seed slots, in one database call. Winners of other brackets follow
 * as those brackets finish.
 */
export async function fillPlayoffSeeds(seasonId: string, bracketId: string): Promise<Result> {
  const { league, supabase, user, season, event } = await adminOfSeason(seasonId);
  if (!isUuid(bracketId)) notFound();
  const { data: rows } = await supabase
    .from("matches")
    .select("*, match_sets(home_points, away_points)")
    .eq("event_id", event.id)
    .is("bracket_id", null)
    .limit(5000);
  const divisions = await loadDivisions(supabase, season);
  if (divisions && [...divisions.of.values()].some((d) => !d))
    return { error: "Some teams have no division. Pick theirs on the Teams page first." };
  // An exhibition doesn't count, played or not; nor does a game between divisions when the season leaves those out
  const games = asCounted(divisions, rows ?? []).filter((m) => !m.exhibition);
  if (!games.some((m) => m.status === "final" || m.status === "forfeit")) return { error: "No regular-season games have been played yet." };
  if (games.some((m) => m.status === "scheduled")) return { error: "The regular season isn't finished: some games have no result yet." };
  const [{ data: slots }, { data: teams }, setup] = await Promise.all([
    supabase
      .from("matches")
      .select("home:home_source, away:away_source, result_status")
      .eq("event_id", event.id)
      .not("bracket_id", "is", null)
      .limit(2000)
      .returns<{ home: Source; away: Source; result_status: string }[]>(),
    supabase.from("teams").select("id").eq("season_id", season.id).order("name").limit(1000),
    currentSetup(supabase, event.id, league.id),
  ]);
  if (!slots?.length || !teams?.length) return { error: "Set up the playoffs first." };
  try {
    const { config } = seasonBrackets(parsePlayoffs(setup), teams.length, divisionSizes(divisions));
    if (slots.every((m) => m.result_status === "none") && playoffsOutdated(config, slots)) {
      return {
        error: divisions
          ? "The brackets were made for other teams or divisions. Update them on the Playoffs page."
          : `The brackets were made for a different number of teams (there are ${teams.length} now). Update them on the Playoffs page.`,
      };
    }
  } catch {} // a setup that can't be read has nothing to compare
  const sport = sportOf(league.sport);
  const order = (list: { id: string }[]) =>
    seedStandings(
      list,
      countedMatches(games),
      (event.tiebreakers ?? league.tiebreakers) as Tiebreaker[],
      sport.scoring === "sets" ? "sets" : "wins",
      sport.ties,
    );
  const standings = { all: order(teams), ...(divisions && { divisions: groups(divisions, teams).map((g) => order(g.teams)) }) };
  const { data, error } = await supabase.rpc("fill_playoff_seeds", { p_event: event.id, p_standings: standings, p_bracket: bracketId });
  if (error) return seedsFail(error, "Couldn't fill the playoff seeds.");
  refresh();
  await logAdminAction(league, user, "playoff_seeds_filled", { detail: { season: season.id, bracket: bracketId, slots: data } });
  return {};
}
