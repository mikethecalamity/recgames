"use server";

import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { logAdminAction } from "@/lib/activity";
import { requireLeagueAdmin } from "@/lib/auth";

/** Saves a game's score by quarter or inning, home first (null clears it). The database checks it adds up to the final. */
export async function saveMatchPeriods(leagueId: string, matchId: string, periods: [number, number][] | null): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(matchId)) return { error: "That match is gone." };
  // Checks the match's own league too
  const { error } = await supabase.rpc("save_match_periods", { p_match: matchId, p_periods: periods });
  if (error) return { error: error.code === "55000" ? error.message : "Couldn't save the scores." };
  await logAdminAction(league, user, "match_periods_changed", { detail: { match: matchId } });
  refresh();
  return {};
}
