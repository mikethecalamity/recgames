"use server";

import { refresh } from "next/cache";
import { logAdminAction } from "@/lib/activity";
import { requireLeagueAdmin } from "@/lib/auth";
import { sportOf } from "@/lib/games/sports";
import { changedKeys, parseLeagueSettings } from "@/lib/league-settings";
import type { FormState } from "@/lib/types";

// Every action re-checks that the caller admins this league; row-level security enforces the same thing again in the database.

export async function saveLeagueSettings(leagueId: string, _: FormState, formData: FormData): Promise<FormState> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const parsed = parseLeagueSettings(formData, sportOf(league.sport).key);
  if ("error" in parsed) return { error: parsed.error };

  const { error } = await supabase.from("leagues").update(parsed.settings).eq("id", league.id);
  if (error) return { error: "Couldn't save settings." };

  refresh();
  await logAdminAction(league, user, "league_settings_saved", { detail: { changed: changedKeys(league, parsed.settings) } });
  return { message: "Saved." };
}
