import { notFound } from "next/navigation";
import { requireLeagueAdmin } from "@/lib/auth";

export interface SeasonRow {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  starts_on: string | null;
  ends_on: string | null;
}

/** The league (admins only) and one of its seasons by address; 404 if it isn't there. */
export async function loadSeason(slug: string, seasonSlug: string) {
  const { league, supabase } = await requireLeagueAdmin(slug);
  const { data: season } = await supabase
    .from("seasons")
    .select("id, slug, name, is_private, starts_on, ends_on")
    .eq("league_id", league.id)
    .eq("slug", seasonSlug)
    .maybeSingle<SeasonRow>();
  if (!season) notFound();
  return { league, supabase, season };
}
