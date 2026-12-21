import "server-only";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { leagueAdminPath } from "./organizations";
import { NO_SITE_URL, outboundOrigin } from "./site-url";
import { supabasePublishableKey, supabaseUrl } from "./supabase/env";
import { createAdminClient } from "./supabase/server";

/**
 * Emails an invite: a Supabase invite for new people, a login link for people
 * who already have an account. Either way the link lands on the organization or league.
 */
export async function sendInviteEmail(email: string, where: { org: string; league?: string }): Promise<string | null> {
  const origin = await outboundOrigin();
  if (!origin) return NO_SITE_URL;
  const redirectTo = `${origin}${where.league ? leagueAdminPath(where.org, where.league) : `/${where.org}/admin`}`;
  // "org" or "org/league", which the Account page passes back (see account/actions.ts)
  const welcome = where.league ? `${where.org}/${where.league}` : where.org;
  // New people land on their account page first to set a password, then go on to the league
  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(email, {
    redirectTo: `${origin}/account?welcome=${encodeURIComponent(welcome)}`,
  });
  if (!error) return null;
  if (error.code === "email_exists" || /already.*registered/i.test(error.message)) {
    const { error: linkError } = await createStatelessClient(supabaseUrl(), supabasePublishableKey(), {
      auth: { persistSession: false },
    }).auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
    return linkError ? linkError.message : null;
  }
  return error.message;
}

export function emailProblem(message: string): string {
  return /rate limit/i.test(message)
    ? "Too many emails were sent in the last hour"
    : /not authorized/i.test(message)
      ? "Supabase's built-in email only sends to your Supabase team. Set up custom SMTP to email anyone"
      : message;
}

/** The account with this email, if there is one (looks through every account). */
export async function accountByEmail(email: string): Promise<{ id: string } | null> {
  const db = createAdminClient();
  for (let page = 1; page <= 20; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    const found = data?.users.find((u) => u.email?.toLowerCase() === email);
    if (found) return { id: found.id };
    if (!data || data.users.length < 1000) return null;
  }
  return null;
}
