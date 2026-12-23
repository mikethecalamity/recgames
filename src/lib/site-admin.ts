import "server-only";
import type { User } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { accountName } from "./account-name";
import { settingsSiteAdmins, siteAdminLoginExpired } from "./site-admin-settings";
import { cache } from "react";
import { getUser, requireUser } from "./auth";
import { createAdminClient } from "./supabase/server";

export { settingsSiteAdmins } from "./site-admin-settings";

/**
 * Whether this user runs the site. Keeps the database list in step with the
 * SITE_ADMIN_EMAILS setting (so database access rules see them too).
 */
export const isSiteAdmin = cache(async (user: User | null): Promise<boolean> => {
  const email = user?.email?.toLowerCase();
  // An unconfirmed address could belong to anyone who typed it at sign-up
  if (!email || !user?.email_confirmed_at) return false;
  const db = createAdminClient();
  const fromSettings = settingsSiteAdmins();

  // Sync the setting into the table: add listed emails, drop ones taken off the list
  if (fromSettings.includes(email)) {
    await db.from("site_admins").upsert({ email, from_settings: true }, { onConflict: "email" });
  }
  const { data: stale } = await db.from("site_admins").select("email").eq("from_settings", true).returns<{ email: string }[]>();
  const removed = (stale ?? []).map((s) => s.email).filter((e) => !fromSettings.includes(e));
  if (removed.length) await db.from("site_admins").delete().in("email", removed).eq("from_settings", true);

  if (fromSettings.includes(email)) return true;
  // Invited site admins only get their powers once they've given their name and phone number,
  // for 24 hours after they last logged in, and after entering a code since that login
  const row = await siteAdminRow(email);
  if (!row || !user || needsSetup(user, row) || siteAdminLoginExpired(user.last_sign_in_at, Date.now())) return false;
  return codeEnteredSinceLogin(user);
});

/** Entered a two-step code since their last login */
export const codeEnteredSinceLogin = cache(async (user: User): Promise<boolean> => {
  if (!user.last_sign_in_at) return false;
  const { data } = await createAdminClient()
    .from("site_admin_codes")
    .select("id")
    .eq("user_id", user.id)
    .gte("used_at", user.last_sign_in_at)
    .limit(1);
  return !!data?.length;
});

/** Invited, set up and recently logged in, but hasn't entered a code since that login */
export async function needsSiteAdminCode(user: User): Promise<boolean> {
  const email = user.email?.toLowerCase();
  if (!email || settingsSiteAdmins().includes(email)) return false;
  const row = await siteAdminRow(email);
  if (!row || needsSetup(user, row) || siteAdminLoginExpired(user.last_sign_in_at, Date.now())) return false;
  return !(await codeEnteredSinceLogin(user));
}

/** The invited site admin's phone number (for masking on the code page) */
export async function siteAdminPhone(email: string): Promise<string | null> {
  return (await siteAdminRow(email.toLowerCase()))?.phone ?? null;
}

/** On the settings list or the site admin table: a cheap first check (the full one is isSiteAdmin) */
export async function isListedSiteAdmin(user: { email?: string | null } | null): Promise<boolean> {
  const email = user?.email?.toLowerCase();
  if (!email) return false;
  return settingsSiteAdmins().includes(email) || !!(await siteAdminRow(email));
}

const siteAdminRow = cache(async (email: string) => {
  const { data } = await createAdminClient()
    .from("site_admins")
    .select("email, phone")
    .eq("email", email)
    .maybeSingle<{ email: string; phone: string | null }>();
  return data;
});

/** An invited site admin who still has to give their name and phone number */
function needsSetup(user: User, row: { phone: string | null }): boolean {
  return !row.phone || !accountName(user);
}

/** Invited site admins who haven't finished setup yet (the founder never has to). */
export async function pendingSiteAdminSetup(user: User): Promise<boolean> {
  const email = user.email?.toLowerCase();
  if (!email || settingsSiteAdmins().includes(email)) return false;
  const row = await siteAdminRow(email);
  return !!row && needsSetup(user, row);
}

/** For /system pages and actions. Looks like a missing page to everyone else. */
export async function requireSiteAdmin(): Promise<User> {
  const user = await requireUser();
  if (!(await isSiteAdmin(user))) {
    if (await pendingSiteAdminSetup(user)) redirect("/system/setup");
    if (await needsSiteAdminCode(user)) redirect("/system/verify");
    // Set up, but their last login was over 24 hours ago: log in again (their own leagues keep working)
    if (await isListedSiteAdmin(user)) redirect("/admin/login?next=system");
    notFound();
  }
  return user;
}

/** Everyone who gets site alerts. */
export async function siteAdminEmails(): Promise<string[]> {
  const { data } = await createAdminClient().from("site_admins").select("email").returns<{ email: string }[]>();
  return [...new Set([...settingsSiteAdmins(), ...(data ?? []).map((a) => a.email.toLowerCase())])];
}

export async function viewerIsSiteAdmin(): Promise<boolean> {
  return isSiteAdmin(await getUser());
}

/**
 * Records a site admin opening or changing a league that isn't theirs.
 * Changes (server actions) are always logged; opening at most once an hour per league.
 */
export async function logSiteAdminVisit(email: string, league: { id: string; name: string }): Promise<void> {
  const h = await headers();
  const changed = !!h.get("next-action");
  const db = createAdminClient();
  let path: string | null = null;
  try {
    path = new URL(h.get("referer") ?? "").pathname;
  } catch {
    path = null;
  }
  if (!changed) {
    const { data: recent } = await db
      .from("site_admin_log")
      .select("id")
      .eq("email", email)
      .eq("league_id", league.id)
      .gte("at", new Date(Date.now() - 60 * 60 * 1000).toISOString())
      .limit(1);
    if (recent?.length) return;
  }
  await db.from("site_admin_log").insert({
    email,
    league_id: league.id,
    league_name: league.name,
    action: changed ? "changed" : "opened",
    path: changed ? path : null,
  });
}

/** Open contact messages, for the red count. */
export async function openMessageCount(): Promise<number> {
  const { count } = await createAdminClient().from("contact_messages").select("id", { count: "exact", head: true }).eq("status", "open");
  return count ?? 0;
}
