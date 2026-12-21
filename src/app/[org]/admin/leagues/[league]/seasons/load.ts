import { notFound } from "next/navigation";
import { requireLeagueAdmin } from "@/lib/auth";
import type { SponsorsMode } from "@/lib/sponsors";

export interface SeasonRow {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  starts_on: string | null;
  ends_on: string | null;
  archived_at?: string | null;
  logo_path?: string | null;
  sponsors_mode?: SponsorsMode;
}

/** The league, by id (admins only), and one of its seasons by address; 404 if it isn't there. */
export async function loadSeason(leagueId: string, seasonSlug: string) {
  const { league, org, supabase } = await requireLeagueAdmin(leagueId);
  const { data: season } = await supabase
    .from("seasons")
    .select("*") // tolerates columns that haven't landed yet
    .eq("league_id", league.id)
    .eq("slug", seasonSlug)
    .maybeSingle<SeasonRow>();
  if (!season) notFound();
  return { league, org, supabase, season };
}
