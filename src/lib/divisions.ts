import type { SupabaseClient } from "@supabase/supabase-js";
import type { Division, Divisions } from "./games/divisions";

export interface DivisionSeason {
  id: string;
  divisions_on?: boolean;
  cross_division_counts?: boolean;
}

/** The season's divisions, or null when they're off (or the columns haven't landed). Throws when they can't be read. */
export async function loadDivisions(db: SupabaseClient, season: DivisionSeason): Promise<Divisions | null> {
  if (!season.divisions_on) return null;
  const [list, teams] = await Promise.all([
    db.from("divisions").select("id, name").eq("season_id", season.id).order("sort_order").returns<Division[]>(),
    db.from("teams").select("id, division_id").eq("season_id", season.id).returns<{ id: string; division_id: string | null }[]>(),
  ]);
  if (list.error || teams.error) throw new Error(`Couldn't load the divisions: ${(list.error ?? teams.error)!.message}`);
  return {
    list: list.data,
    of: new Map(teams.data.map((t) => [t.id, t.division_id])),
    counts: season.cross_division_counts !== false,
  };
}
