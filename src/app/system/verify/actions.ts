"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { EMAIL_DOMAIN, sendEmail } from "@/lib/email";
import { needsSiteAdminCode } from "@/lib/site-admin";
import { createAdminClient } from "@/lib/supabase/server";
import { CODE_MINUTES, CODE_TRIES, CODES_PER_15_MIN, codeMatches, hashCode, newCode } from "@/lib/two-step";

/** Sends a new 6-digit code (email for now; texting comes with Twilio Verify). */
export async function sendSiteAdminCode(channel: "email"): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!(await needsSiteAdminCode(user))) redirect("/system");
  if (channel !== "email" || !user.email) return { error: "That option isn't available yet." };

  const db = createAdminClient();
  const { count } = await db
    .from("site_admin_codes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", new Date(Date.now() - 15 * 60_000).toISOString());
  if ((count ?? 0) >= CODES_PER_15_MIN) return { error: "Too many codes sent. Wait a few minutes and try again." };

  const code = newCode();
  const { error } = await db.from("site_admin_codes").insert({
    user_id: user.id,
    code_hash: hashCode(user.id, code),
    channel,
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
  });
  if (error) return { error: "Couldn't make a code. Try again." };

  const sent = await sendEmail({
    from: `RecGames <login@${EMAIL_DOMAIN}>`,
    to: user.email,
    subject: `${code} is your RecGames site admin code`,
    text: `Your RecGames site admin code is ${code}. It works for ${CODE_MINUTES} minutes.\n\nIf you didn't just log in to RecGames, someone may have your password: change it on your Account page.`,
    html: `<p>Your RecGames site admin code is</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>It works for ${CODE_MINUTES} minutes.</p><p style="color:#666">If you didn't just log in to RecGames, someone may have your password: change it on your Account page.</p>`,
  });
  if (sent.error) return { error: `The email didn't send (${sent.error}).` };
  return {};
}

/** Checks the code; right → on to Site admin. */
export async function verifySiteAdminCode(typed: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!(await needsSiteAdminCode(user))) redirect("/system");
  const db = createAdminClient();
  const { data: latest } = await db
    .from("site_admin_codes")
    .select("id, code_hash, attempts, expires_at")
    .eq("user_id", user.id)
    .is("used_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; code_hash: string; attempts: number; expires_at: string }>();
  if (!latest || new Date(latest.expires_at).getTime() < Date.now()) return { error: "That code has expired. Send a new one." };
  if (latest.attempts >= CODE_TRIES) return { error: "Too many tries. Send a new code." };
  await db
    .from("site_admin_codes")
    .update({ attempts: latest.attempts + 1 })
    .eq("id", latest.id);
  if (!codeMatches(user.id, typed, latest.code_hash)) return { error: "That code isn't right. Check it and try again." };
  await db.from("site_admin_codes").update({ used_at: new Date().toISOString() }).eq("id", latest.id);
  redirect("/system");
}
