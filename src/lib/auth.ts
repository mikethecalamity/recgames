import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { isSiteAdmin } from "./site-admin";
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
 * hot paths like live pages; use getUser when the full, current account is needed.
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

/**
 * Loads a league by slug and confirms the signed-in user is one of its admins (or a site admin).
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
  if (admin) return { user, league, supabase, role: admin.role, siteAdmin: false };
  // Don't reveal admin pages of other people's leagues
  if (!isSiteAdmin(user)) notFound();
  return { user, league, supabase, role: "owner" as AdminRole, siteAdmin: true };
});
