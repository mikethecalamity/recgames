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

/** Whether the visitor runs this organization or one of its leagues. Admin rows are readable only by admins (site admins too). */
export const runsOrg = cache(async (orgId: string): Promise<boolean> => {
  const supabase = await createClient();
  const [{ count: orgAdmins }, { count: leagueAdmins }] = await Promise.all([
    supabase.from("org_admins").select("user_id", { count: "exact", head: true }).eq("org_id", orgId),
    supabase.from("league_admins").select("user_id, leagues!inner(org_id)", { count: "exact", head: true }).eq("leagues.org_id", orgId),
  ]);
  return (orgAdmins ?? 0) + (leagueAdmins ?? 0) > 0;
});
