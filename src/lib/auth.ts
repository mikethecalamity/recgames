import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { accountName } from "./account-name";
import { createClient } from "./supabase/server";
import type { User } from "@supabase/supabase-js";
import { isUuid } from "./accounts";
import type { AdminRole, League, Organization } from "./types";

/** The signed-in user, or null. Verified with Supabase on every call (not just the cookie). */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

/**
 * Just who's signed in (id and email), from their verified session token: no trip to Supabase. For
 * hot paths like live boards; use getUser when the full, current account is needed.
 */
export const getSignedIn = cache(async (): Promise<{ id: string; email: string | null } | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub || c.is_anonymous) return null;
  return { id: c.sub, email: typeof c.email === "string" ? c.email : null };
});

export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/admin/login");
  return user;
}

/** Admin pages: anyone who hasn't given their first and last name goes to Account first. */
export async function requireNamedUser() {
  const user = await requireUser();
  if (!accountName(user)) redirect("/account?name=1");
  return user;
}

type Db = Awaited<ReturnType<typeof createClient>>;

/** A site admin who isn't an admin of this organization may open it as an owner (it's logged against one of its leagues). */
async function siteAdminPass(user: User, org: Organization, supabase: Db): Promise<boolean> {
  const { isSiteAdmin, logSiteAdminVisit } = await import("./site-admin");
  if (!(await isSiteAdmin(user))) return false;
  const { data: main } = await supabase
    .from("leagues")
    .select("id")
    .eq("org_id", org.id)
    .order("is_main", { ascending: false })
    .order("created_at")
    .order("id")
    .limit(1)
    .maybeSingle<{ id: string }>();
  if (main) await logSiteAdminVisit(user.email!, { id: main.id, name: org.name });
  return true;
}

/**
 * Loads a league by id and confirms the signed-in user may admin it: a league admin, an admin of its organization
 * (who counts as an owner), or a site admin. Use in every admin page and server action that touches a league.
 */
export const requireLeagueAdmin = cache(async (leagueId: string) => {
  const user = await requireUser();
  if (!isUuid(leagueId)) notFound();
  const supabase = await createClient();
  const { data } = await supabase
    .from("leagues")
    .select("*, org:organizations(*)")
    .eq("id", leagueId)
    .maybeSingle<League & { org: Organization }>();
  if (!data) notFound();
  const { org, ...league } = data;

  const [{ data: admin }, { data: orgAdmin }] = await Promise.all([
    supabase.from("league_admins").select("role").eq("league_id", league.id).eq("user_id", user.id).maybeSingle<{ role: AdminRole }>(),
    supabase.from("org_admins").select("role").eq("org_id", org.id).eq("user_id", user.id).maybeSingle<{ role: AdminRole }>(),
  ]);
  const { isSiteAdmin, logSiteAdminVisit } = await import("./site-admin");
  if (orgAdmin) return { user, league, org, supabase, role: "owner" as AdminRole, siteAdmin: false };
  if (!admin) {
    // Site admins can open any league, as an owner would (and it's logged)
    if (!(await isSiteAdmin(user))) notFound(); // don't reveal admin pages of other people's leagues
    await logSiteAdminVisit(user.email!, league);
    return { user, league, org, supabase, role: "owner" as AdminRole, siteAdmin: true };
  }
  // Site admins who are a plain admin here still get owner powers (manage owners and admins)
  if (admin.role !== "owner" && (await isSiteAdmin(user)))
    return { user, league, org, supabase, role: "owner" as AdminRole, siteAdmin: false };
  return { user, league, org, supabase, role: admin.role, siteAdmin: false };
});

/** Like requireLeagueAdmin, but only owners (who manage the admin list) pass. */
export async function requireLeagueOwner(leagueId: string) {
  const admin = await requireLeagueAdmin(leagueId);
  if (admin.role !== "owner") throw new Error("Only league owners can do that.");
  return admin;
}

async function loadOrgById(orgId: string) {
  const user = await requireUser();
  if (!isUuid(orgId)) notFound();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("*").eq("id", orgId).maybeSingle<Organization>();
  if (!org) notFound();
  return { user, org, supabase };
}

/** Confirms the signed-in user admins this organization (or is a site admin). Org admins control every league in it. */
export const requireOrgAdmin = cache(async (orgId: string) => {
  const { user, org, supabase } = await loadOrgById(orgId);
  const { data: admin } = await supabase
    .from("org_admins")
    .select("role")
    .eq("org_id", org.id)
    .eq("user_id", user.id)
    .maybeSingle<{ role: AdminRole }>();
  if (!admin) {
    if (!(await siteAdminPass(user, org, supabase))) notFound(); // don't reveal admin pages of other people's organizations
    return { user, org, supabase, role: "owner" as AdminRole, siteAdmin: true };
  }
  if (admin.role !== "owner") {
    const { isSiteAdmin } = await import("./site-admin");
    if (await isSiteAdmin(user)) return { user, org, supabase, role: "owner" as AdminRole, siteAdmin: false };
  }
  return { user, org, supabase, role: admin.role, siteAdmin: false };
});

/** Like requireOrgAdmin, but only owners (who manage the admin list) pass. */
export async function requireOrgOwner(orgId: string) {
  const admin = await requireOrgAdmin(orgId);
  if (admin.role !== "owner") throw new Error("Only organization owners can do that.");
  return admin;
}

/**
 * For the organization's players: org admins and admins of any of its leagues (they build rosters) pass.
 * `role` is owner for org admins and site admins, admin for league admins.
 */
export const requireOrgStaff = cache(async (orgId: string) => {
  const { user, org, supabase } = await loadOrgById(orgId);
  const [{ data: orgAdmin }, { data: leagueAdmin }] = await Promise.all([
    supabase.from("org_admins").select("role").eq("org_id", org.id).eq("user_id", user.id).maybeSingle<{ role: AdminRole }>(),
    supabase.from("league_admins").select("league_id, leagues!inner(org_id)").eq("user_id", user.id).eq("leagues.org_id", org.id).limit(1),
  ]);
  if (orgAdmin) return { user, org, supabase, role: orgAdmin.role, siteAdmin: false, orgAdmin: true };
  if (leagueAdmin?.length) return { user, org, supabase, role: "admin" as AdminRole, siteAdmin: false, orgAdmin: false };
  if (!(await siteAdminPass(user, org, supabase))) notFound();
  return { user, org, supabase, role: "owner" as AdminRole, siteAdmin: true, orgAdmin: true };
});
