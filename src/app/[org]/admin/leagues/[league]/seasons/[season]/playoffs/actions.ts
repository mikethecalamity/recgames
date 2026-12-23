"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { logAdminAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import type { Source } from "@/lib/games/brackets";
import { fitPlayoffs, parsePlayoffs, playoffsOutdated } from "@/lib/games/playoffs";
import { buildSeasonPlayoffs, seedStandings, countedMatches } from "@/lib/games/season-playoffs";
import { sportOf } from "@/lib/games/sports";
import type { Tiebreaker } from "@/lib/games/standings";
import { createClient } from "@/lib/supabase/server";

// A season's playoffs. League admins only: the season is looked up by id, then its league is checked with
// requireLeagueAdmin; the database functions check it again and that every id belongs to this season.
type Result = { error?: string; message?: string };

async function adminOfSeason(seasonId: string) {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("*")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string; is_template?: boolean }>();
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

  const [{ data: courts, error: courtsError }, { count: teamCount, error: teamsError }] = await Promise.all([
    supabase.from("event_courts").select("court_id").eq("event_id", event.id).is("weekday", null).order("sort_order").limit(200),
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("season_id", season.id),
  ]);
  if (courtsError || teamsError) return { error: "Couldn't save the playoffs." };
  let built;
  try {
    // Before any team is in, every bracket is made; the season's own setup keeps the skipped ones
    built = buildSeasonPlayoffs(
      teamCount ? fitPlayoffs(cfg, teamCount).config : cfg,
      (courts ?? []).map((c) => c.court_id as string),
    );
  } catch (e) {
    return { error: (e as Error).message };
  }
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
  // An exhibition doesn't count, played or not
  const games = (rows ?? []).filter((m) => !m.exhibition);
  if (!games.some((m) => m.status === "final" || m.status === "forfeit")) return { error: "No regular-season games have been played yet." };
  if (games.some((m) => m.status === "scheduled")) return { error: "The regular season isn't finished: some games have no result yet." };
  const [{ data: slots }, { data: teams }, { data: own }, { data: shared }] = await Promise.all([
    supabase
      .from("matches")
      .select("home:home_source, away:away_source, result_status")
      .eq("event_id", event.id)
      .not("bracket_id", "is", null)
      .limit(2000)
      .returns<{ home: Source; away: Source; result_status: string }[]>(),
    supabase.from("teams").select("id").eq("season_id", season.id).limit(1000),
    supabase.from("events").select("playoffs").eq("id", event.id).maybeSingle<{ playoffs: unknown }>(),
    supabase.from("leagues").select("playoffs").eq("id", league.id).maybeSingle<{ playoffs: unknown }>(),
  ]);
  if (!slots?.length || !teams?.length) return { error: "Set up the playoffs first." };
  try {
    const { config } = fitPlayoffs(parsePlayoffs(own?.playoffs ?? shared?.playoffs ?? []), teams.length);
    if (slots.every((m) => m.result_status === "none") && playoffsOutdated(config, slots)) {
      return {
        error: `The brackets were made for a different number of teams (there are ${teams.length} now). Update them on the Playoffs page.`,
      };
    }
  } catch {} // a setup that can't be read has nothing to compare
  const sport = sportOf(league.sport);
  const all = seedStandings(
    teams,
    countedMatches(games),
    (event.tiebreakers ?? league.tiebreakers) as Tiebreaker[],
    sport.scoring === "sets" ? "sets" : "wins",
    sport.ties,
  );
  const { data, error } = await supabase.rpc("fill_playoff_seeds", { p_event: event.id, p_standings: { all }, p_bracket: bracketId });
  if (error) return seedsFail(error, "Couldn't fill the playoff seeds.");
  refresh();
  await logAdminAction(league, user, "playoff_seeds_filled", { detail: { season: season.id, bracket: bracketId, slots: data } });
  return {};
}
