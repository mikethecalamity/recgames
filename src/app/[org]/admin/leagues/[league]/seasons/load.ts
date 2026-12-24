import { notFound } from "next/navigation";
import { requireLeagueAdmin } from "@/lib/auth";
import { findSeason } from "@/lib/org-load";
import type { SponsorsMode } from "@/lib/sponsors";

export interface SeasonRow {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  starts_on: string | null;
  ends_on: string | null;
  archived_at?: string | null;
  /** A season template: only its settings, venues and playoffs are shown */
  is_template?: boolean;
  /** Undefined until the columns land */
  divisions_on?: boolean;
  cross_division_counts?: boolean;
  logo_path?: string | null;
  sponsors_mode?: SponsorsMode;
}

/** The league, by id (admins only), and one of its seasons by address; 404 if it isn't there. */
export async function loadSeason(leagueId: string, seasonSlug: string) {
  const { league, org, supabase } = await requireLeagueAdmin(leagueId);
  const season = await findSeason<SeasonRow>(supabase, league.id, seasonSlug);
  if (!season) notFound();
  return { league, org, supabase, season };
}
