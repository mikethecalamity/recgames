"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { checkGames, conflictPair, dropChangedIds, gameKey, type Game, readSettings, saveRows } from "@/lib/games/season-build";
import { createClient } from "@/lib/supabase/server";
import { loadSchedule } from "./load";

/**
 * Saves the regular-season schedule. League admins only: the season is looked up by id, then its league is checked with
 * requireLeagueAdmin. Every night, time, court and team is checked against what the season has. Playoff games are never
 * touched, nor are games with a result; the save is refused if one came in meanwhile. save_schedule does the change in one transaction and logs it.
 * The generator's settings have their own save, below.
 */
export async function saveSchedule(
  seasonId: string,
  input: { games: unknown; version: unknown; played: unknown },
): Promise<{ error?: string; version?: number | null; games?: Game[] }> {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("*")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string; archived_at?: string | null }>();
  if (!season) notFound();
  const { league, supabase } = await requireLeagueAdmin(season.league_id);
  if (season.archived_at) return { error: "This season is archived, so it can't be changed." };

  let data;
  try {
    data = await loadSchedule(supabase, league, season);
  } catch {
    return { error: "Couldn't read the season, so nothing was changed. Try again." };
  }
  // Never changed here, and left out of what's saved
  const played = data.games.filter((g) => g.played);
  // The admin worked from the games they saw as played: with another one now, their schedule may hold it twice
  const seen = new Set(Array.isArray(input?.played) ? input.played : []);
  if (seen.size !== played.length || played.some((g) => !seen.has(g.id))) {
    return { error: "A game's result changed since you opened this page, so nothing was saved. Reload to see it." };
  }
  let games;
  try {
    games = dropChangedIds(data.games, checkGames(data.setup, input?.games, played));
  } catch (e) {
    return { error: (e as Error).message };
  }

  const version = Number.isInteger(input.version) ? (input.version as number) : null;
  const { error } = await supabase.rpc("save_schedule", {
    p_event: data.eventId,
    p_matches: saveRows(data.setup, games, league.timezone),
    p_version: version,
    p_played: played.map((g) => g.id),
  });
  // 55000: a result came in, or someone else saved first; nothing changed
  if (error?.code === "55000") return { error: `${error.message}. Reload to see it.` };
  if (error) return { error: error.code === "22023" ? error.message : "Couldn't save the schedule." };
  const locked = new Set(games.filter((g) => g.locked).map(gameKey));

  const { error: rulesError } = await supabase
    .from("events")
    .update({ schedule_rules: { ...data.stored, locked: [...locked] } })
    .eq("id", data.eventId);
  // Read back so the page has the new games' ids for its next save
  const fresh = await loadSchedule(supabase, league, season).catch(() => null);
  const saved = {
    version: version === null ? null : version + 1,
    games: fresh?.games.map((g) => ({ ...g, locked: !!g.locked || locked.has(gameKey(g)) })),
  };
  refresh();
  if (rulesError) return { ...saved, error: "The games are saved, but the locks aren't. Save again." };
  return saved;
}

/** Saves the generator's settings alone, keeping the saved games and their locks. League admins only, as above. */
export async function saveScheduleSettings(seasonId: string, settings: unknown): Promise<{ error?: string }> {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("*")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string; archived_at?: string | null }>();
  if (!season) notFound();
  const { supabase } = await requireLeagueAdmin(season.league_id);
  if (season.archived_at) return { error: "This season is archived, so it can't be changed." };

  const failed = { error: "Couldn't save the settings. Try again." };
  const event = await supabase
    .from("events")
    .select("id, schedule_rules, schedule_version")
    .eq("season_id", season.id)
    .single<{ id: string; schedule_rules: Record<string, unknown> | null; schedule_version: number }>();
  if (!event.data) return failed;
  // One that's off isn't in the settings: null takes the saved one's place
  const rules = { cross: null, swissVs: null, ...readSettings(settings) };
  const { data, error } = await supabase
    .from("events")
    .update({ schedule_rules: { ...event.data.schedule_rules, ...rules } })
    .eq("id", event.data.id)
    // Only if no schedule (and its locks, kept here too) was saved since it was read
    .eq("schedule_version", event.data.schedule_version)
    .select("id");
  if (error || !data?.length) return failed;
  refresh();
  return {};
}

/**
 * Adds or removes a "never at the same time" pair for a season's schedule. League admins only, as above; both teams must
 * be in the season and it mustn't be archived.
 */
export async function setTeamConflict(seasonId: string, teamA: unknown, teamB: unknown, on: unknown): Promise<{ error?: string }> {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("*")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string; archived_at?: string | null }>();
  if (!season) notFound();
  const { supabase } = await requireLeagueAdmin(season.league_id);
  if (season.archived_at) return { error: "This season is archived, so it can't be changed." };

  const [event, teams] = await Promise.all([
    supabase.from("events").select("id").eq("season_id", season.id).single<{ id: string }>(),
    supabase.from("teams").select("id").eq("season_id", season.id),
  ]);
  const failed = { error: "Couldn't save that. Try again." };
  if (!event.data || !teams.data) return failed;
  const pair = conflictPair(
    teams.data.map((t) => t.id as string),
    teamA,
    teamB,
  );
  if (!pair) return { error: "Pick two different teams in this season." };
  const row = { event_id: event.data.id, team_a: pair[0], team_b: pair[1] };
  const { error } = on
    ? await supabase.from("team_conflicts").upsert(row, { onConflict: "event_id,team_a,team_b", ignoreDuplicates: true })
    : await supabase.from("team_conflicts").delete().match(row);
  return error ? failed : {};
}
