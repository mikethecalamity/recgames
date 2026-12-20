import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { accountName } from "./account-name";
import { createClient } from "./supabase/server";
import type { AdminRole, League } from "./types";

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

/**
 * Loads a league by slug and confirms the signed-in user is one of its admins.
 * Use in every admin page and server action that touches a league.
 */
export const requireLeagueAdmin = cache(async (slug: string) => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: league } = await supabase.from("leagues").select("*").eq("slug", slug).maybeSingle<League>();
  if (!league) notFound();

  const { data: admin } = await supabase
    .from("league_admins")
    .select("role")
    .eq("league_id", league.id)
    .eq("user_id", user.id)
    .maybeSingle<{ role: AdminRole }>();
  if (!admin) {
    // Site admins can open any league, as an owner would (and it's logged)
    const { isSiteAdmin, logSiteAdminVisit } = await import("./site-admin");
    if (!(await isSiteAdmin(user))) notFound(); // don't reveal admin pages of other people's leagues
    await logSiteAdminVisit(user.email!, league);
    return { user, league, supabase, role: "owner" as AdminRole, siteAdmin: true };
  }

  // Site admins who are a plain admin here still get owner powers (manage owners and admins)
  if (admin.role !== "owner") {
    const { isSiteAdmin } = await import("./site-admin");
    if (await isSiteAdmin(user)) return { user, league, supabase, role: "owner" as AdminRole, siteAdmin: false };
  }
  return { user, league, supabase, role: admin.role, siteAdmin: false };
});

/** Like requireLeagueAdmin, but only owners (who manage the admin list) pass. */
export async function requireLeagueOwner(slug: string) {
  const admin = await requireLeagueAdmin(slug);
  if (admin.role !== "owner") throw new Error("Only league owners can do that.");
  return admin;
}
