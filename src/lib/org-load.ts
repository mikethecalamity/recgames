import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { createClient } from "./supabase/server";
import type { League, Organization } from "./types";

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** An organization by address, for pages. Hidden (private) ones are a 404 for people who can't see them. */
export const loadOrg = cache(async (orgSlug: string) => {
  if (!SLUG.test(orgSlug)) notFound();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("*").eq("slug", orgSlug).maybeSingle<Organization>();
  if (!org) notFound();
  return { org, supabase };
});

/** A league by addresses, for pages: no leagueSlug means the organization's main league. 404 when it isn't visible. */
export const loadLeagueBySlugs = cache(async (orgSlug: string, leagueSlug?: string) => {
  const { org, supabase } = await loadOrg(orgSlug);
  if (leagueSlug !== undefined && !SLUG.test(leagueSlug)) notFound();
  const q = supabase.from("leagues").select("*").eq("org_id", org.id);
  const { data: league } = await (leagueSlug === undefined ? q.eq("is_main", true) : q.eq("slug", leagueSlug)).maybeSingle<League>();
  if (!league) notFound();
  return { org, league, supabase };
});
