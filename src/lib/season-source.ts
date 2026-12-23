import "server-only";
import { isUuid } from "./accounts";
import { freshPlayoffs, parsePlayoffs, type PlayoffConfig } from "./games/playoffs";
import type { createClient } from "./supabase/server";

export interface SeasonSource {
  seasonId: string;
  tiebreakers: string[] | null;
  set_format: "fixed" | "best_of" | null;
  sets_per_match: number | null;
  weekdays: number[];
  regular_weeks: number | null;
  /** Its brackets for a new season; null = it follows the league's */
  playoffs: PlayoffConfig | null;
}

/** The season of this league that a new or imported one starts from. */
export async function seasonSource(
  supabase: Awaited<ReturnType<typeof createClient>>,
  leagueId: string,
  seasonId: string,
): Promise<SeasonSource | { error: string }> {
  if (!isUuid(seasonId)) return { error: "Pick a season to start from." };
  const { data } = await supabase
    .from("events")
    .select("tiebreakers, set_format, sets_per_match, weekdays, regular_weeks, playoffs")
    .eq("season_id", seasonId)
    .eq("league_id", leagueId)
    .maybeSingle<Omit<SeasonSource, "playoffs" | "seasonId"> & { playoffs: unknown }>();
  if (!data) return { error: "Couldn't read the season to start from. Try again." };
  try {
    return { ...data, seasonId, playoffs: data.playoffs ? freshPlayoffs(parsePlayoffs(data.playoffs)) : null };
  } catch {
    return { error: "That season's playoff brackets can't be copied. Open its Playoffs page and save them again." };
  }
}
