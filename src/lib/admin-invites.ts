import "server-only";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { accountName } from "./account-name";
import { welcomePath } from "./organizations";
import { NO_SITE_URL, outboundOrigin } from "./site-url";
import { supabasePublishableKey, supabaseUrl } from "./supabase/env";
import { createAdminClient } from "./supabase/server";

/**
 * Emails someone their way in: a Supabase invite for new people, a login link for people who already have an account.
 * New people, and anyone who never finished setting up (no name saved), land on Create your account and then go on to
 * `welcome` (see welcomePath); everyone else goes straight there.
 */
export async function emailWayIn(email: string, welcome: string): Promise<string | null> {
  const origin = await outboundOrigin();
  if (!origin) return NO_SITE_URL;
  const setUp = `${origin}/account?welcome=${encodeURIComponent(welcome)}`;
  const { error } = await createAdminClient().auth.admin.inviteUserByEmail(email, { redirectTo: setUp });
  if (!error) return null;
  if (error.code === "email_exists" || /already.*registered/i.test(error.message)) {
    const account = await accountByEmail(email);
    const emailRedirectTo = account && !account.named ? setUp : `${origin}${welcomePath(welcome)}`;
    const { error: linkError } = await createStatelessClient(supabaseUrl(), supabasePublishableKey(), {
      auth: { persistSession: false },
    }).auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo } });
    return linkError ? linkError.message : null;
  }
  return error.message;
}

/** Emails an admin invite to an organization, or to one of its leagues. */
export const sendInviteEmail = (email: string, where: { org: string; league?: string }) =>
  emailWayIn(email, where.league ? `${where.org}/${where.league}` : where.org);

export function emailProblem(message: string): string {
  return /rate limit/i.test(message)
    ? "Too many emails were sent in the last hour"
    : /not authorized/i.test(message)
      ? "Supabase's built-in email only sends to your Supabase team. Set up custom SMTP to email anyone"
      : message;
}

/** The account with this email, if there is one (looks through every account). `named`: they've saved their name. */
export async function accountByEmail(email: string): Promise<{ id: string; named: boolean } | null> {
  const db = createAdminClient();
  for (let page = 1; page <= 20; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    const found = data?.users.find((u) => u.email?.toLowerCase() === email);
    if (found) return { id: found.id, named: !!accountName(found) };
    if (!data || data.users.length < 1000) return null;
  }
  return null;
}
