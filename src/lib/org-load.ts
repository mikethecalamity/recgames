import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { createClient } from "./supabase/server";
import type { League, Organization } from "./types";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Addresses are saved in lowercase; typing one in capitals opens the same page

type Db = Awaited<ReturnType<typeof createClient>>;

// An address that was changed keeps opening the same page (old_addresses), until something else takes it.

async function oldOrg(supabase: Db, slug: string) {
  const { data } = await supabase
    .from("old_addresses")
    .select("org:organizations(*)")
    .eq("slug", slug)
    .is("league_id", null)
    .maybeSingle<{ org: Organization | null }>();
  return data?.org ?? null;
}

async function oldLeague(supabase: Db, orgId: string, slug: string) {
  const { data } = await supabase
    .from("old_addresses")
    .select("league:leagues(*)")
    .eq("org_id", orgId)
    .eq("slug", slug)
    .is("season_id", null)
    .not("league_id", "is", null)
    .maybeSingle<{ league: League | null }>();
  return data?.league ?? null;
}

/** A league's season by its address, or by one it used to have. Null when it isn't visible. */
export async function findSeason<T>(supabase: Db, leagueId: string, typed: string): Promise<T | null> {
  const slug = typed.toLowerCase();
  if (!SLUG.test(slug)) return null;
  // "*" tolerates columns that haven't landed yet
  const { data } = await supabase.from("seasons").select("*").eq("league_id", leagueId).eq("slug", slug).maybeSingle();
  if (data) return data as T;
  const { data: old } = await supabase
    .from("old_addresses")
    .select("season:seasons(*)")
    .eq("league_id", leagueId)
    .eq("slug", slug)
    .not("season_id", "is", null)
    .maybeSingle<{ season: T | null }>();
  return old?.season ?? null;
}

/** An organization by address, for pages. Hidden (private) ones are a 404 for people who can't see them. */
export const loadOrg = cache(async (typed: string) => {
  const orgSlug = typed.toLowerCase();
  if (!SLUG.test(orgSlug)) notFound();
  const supabase = await createClient();
  const { data: live } = await supabase.from("organizations").select("*").eq("slug", orgSlug).maybeSingle<Organization>();
  const org = live ?? (await oldOrg(supabase, orgSlug));
  if (!org) notFound();
  return { org, supabase };
});

export interface ActiveSeason {
  id: string;
  slug: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  leagues: Pick<League, "name" | "slug" | "is_main" | "timezone">;
}

/** An organization's active (not archived) seasons the public can see, newest first. Row-level security would show admins private ones too. */
export const activeSeasons = cache(async (org: Organization) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("seasons")
    .select("id, slug, name, starts_on, ends_on, leagues!inner(name, slug, is_main, org_id, timezone)")
    .eq("leagues.org_id", org.id)
    .eq("leagues.is_private", false)
    .eq("is_private", false)
    .is("archived_at", null)
    .order("starts_on", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .returns<ActiveSeason[]>();
  return data ?? [];
});

/**
 * A league by addresses. No leagueSlug means the organization's only league; with several, the one whose seasons used to
 * live at the organization's address (not `is_main` any more). Null when it isn't visible (private).
 */
export const findLeague = cache(async (orgSlug: string, typed?: string) => {
  const leagueSlug = typed?.toLowerCase();
  const { org, supabase } = await loadOrg(orgSlug);
  if (leagueSlug !== undefined && !SLUG.test(leagueSlug)) return null;
  const q = supabase.from("leagues").select("*").eq("org_id", org.id);
  const own = org.multiple_leagues ? "had_org_address" : "is_main";
  const { data: live } = await (leagueSlug === undefined ? q.eq(own, true) : q.eq("slug", leagueSlug)).maybeSingle<League>();
  const league = live ?? (leagueSlug === undefined ? null : await oldLeague(supabase, org.id, leagueSlug));
  return league ? { org, league, supabase } : null;
});

/** Like findLeague, for pages: 404 when the league isn't visible. */
export async function loadLeagueBySlugs(orgSlug: string, leagueSlug?: string) {
  return (await findLeague(orgSlug, leagueSlug)) ?? notFound();
}
