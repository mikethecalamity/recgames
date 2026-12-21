"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { checkGames, gameKey, readSettings, saveRows } from "@/lib/games/season-build";
import { createClient } from "@/lib/supabase/server";
import { loadSchedule } from "./load";

/**
 * Saves the regular-season schedule. League admins only: the season is looked up by id, then its league is checked with
 * requireLeagueAdmin. Every night, time, court and team is checked against what the season has. Playoff games are never
 * touched, and nothing is saved once a game has a result. save_schedule does the change in one transaction and logs it.
 */
export async function saveSchedule(
  seasonId: string,
  input: { games: unknown; settings: unknown; version: unknown },
): Promise<{ error?: string; version?: number | null }> {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("id, league_id")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string }>();
  if (!season) notFound();
  const { league, supabase } = await requireLeagueAdmin(season.league_id);

  let data;
  try {
    data = await loadSchedule(supabase, league.org_id, season.id);
  } catch {
    return { error: "Couldn't read the season, so nothing was changed. Try again." };
  }
  if (data.hasResults) {
    return { error: "Games already have results (or are postponed or cancelled), so the schedule can't be replaced." };
  }
  let games;
  try {
    games = checkGames(data.setup, input?.games);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (!games.length) return { error: "There are no games to save." };

  const version = Number.isInteger(input.version) ? (input.version as number) : null;
  const args = { p_event: data.eventId, p_matches: saveRows(data.setup, games, league.timezone) };
  let { error } = await supabase.rpc("save_schedule", { ...args, p_version: version });
  // The version check hasn't landed yet
  if (error?.code === "PGRST202") ({ error } = await supabase.rpc("save_schedule", args));
  // 55000: a result came in, or someone else saved first; nothing changed
  if (error?.code === "55000") return { error: `${error.message}. Reload to see it.` };
  if (error) return { error: error.code === "22023" ? error.message : "Couldn't save the schedule." };
  const saved = { version: version === null ? null : version + 1 };

  const { error: rulesError } = await supabase
    .from("events")
    .update({ schedule_rules: { ...data.stored, ...readSettings(input.settings), locked: games.filter((g) => g.locked).map(gameKey) } })
    .eq("id", data.eventId);
  refresh();
  if (rulesError) return { ...saved, error: "The games are saved, but the settings and locks aren't. Save again." };
  return saved;
}
