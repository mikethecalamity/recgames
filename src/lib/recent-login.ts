import "server-only";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "./supabase/env";
import { createClient } from "./supabase/server";

/** How long after opening an email link (invite, reset, login link) they can set a password without the old one */
const EMAIL_LINK_MINUTES = 60;

/**
 * Whether this session came from an email link in the last hour (an invite, a password reset or
 * a login link), so the person just proved they own the email and may not have a password yet.
 */
export async function recentEmailLinkLogin(): Promise<boolean> {
  const now = Date.now();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const amr = (data?.claims?.amr ?? []) as ({ method: string; timestamp: number } | string)[];
  const entries = amr.filter((a): a is { method: string; timestamp: number } => typeof a === "object" && !!a);
  const latest = entries.sort((a, b) => b.timestamp - a.timestamp)[0];
  return !!latest && latest.method !== "password" && now / 1000 - latest.timestamp < EMAIL_LINK_MINUTES * 60;
}

/** Checks a password without touching this browser's session (the check's own session is signed out right away). */
export async function passwordIsRight(email: string, password: string): Promise<boolean> {
  if (!password) return false;
  const client = createStatelessClient(supabaseUrl(), supabasePublishableKey(), { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) return false;
  await client.auth.signOut({ scope: "local" }).catch(() => {});
  return true;
}
