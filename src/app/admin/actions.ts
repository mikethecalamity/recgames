"use server";

import { logActivity } from "@/lib/activity";

import { redirect } from "next/navigation";
import { NO_SITE_URL, outboundOrigin } from "@/lib/site-url";
import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { claimInvites } from "@/lib/invites";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";

export async function signIn(_: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (!error) {
    await claimInvites(data.user);
    // Activity log: one entry for each league they run
    const { data: mine } = await supabase
      .from("league_admins")
      .select("league_id")
      .eq("user_id", data.user.id)
      .returns<{ league_id: string }[]>();
    for (const m of mine ?? []) {
      await logActivity({
        leagueId: m.league_id,
        kind: "admin_login",
        actorLabel: data.user.email ?? null,
        userId: data.user.id,
      });
    }
  }
  if (error) {
    return {
      error: error.message.includes("Email not confirmed")
        ? "Check your inbox and click the confirmation link first."
        : "That email and password don't match.",
    };
  }
  // Logging in again to open Site admin: back there. Otherwise home, which shows their leagues
  redirect(formData.get("next") === "system" ? "/system" : "/");
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email) return { error: "Enter your email." };
  if (password.length < 8) return { error: "Use a password with at least 8 characters." };

  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin}/admin` },
  });
  if (error) return { error: error.message };

  // If email confirmation is turned off in Supabase, we're already signed in.
  if (data.session) {
    await claimInvites(data.user);
    redirect("/admin");
  }
  // Back to login, which shows "Almost done: check your email…"
  redirect(`/admin/login?signup=1&email=${encodeURIComponent(email)}`);
}

/** Passwordless login for existing accounts (e.g. invited admins). */
export async function sendLoginLink(_: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter your email." };
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  // A cookie-less client: the link is verified by token hash in /auth/confirm,
  // so it works even when opened on another device.
  const { error } = await createStatelessClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false },
  }).auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: `${origin}/admin` } });
  // Same message either way, so this can't be used to check who has an account
  if (error && error.status === 429) return { error: "Too many emails were sent recently. Try again in a bit." };
  return { message: "If that email has an account, a login link is on its way." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

/**
 * "Forgot password?": emails a reset link (Supabase's "Reset password" email) that
 * logs them in and opens the Account page to choose a new password.
 */
export async function sendPasswordReset(_: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter your email." };
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const { error } = await createStatelessClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false },
  }).auth.resetPasswordForEmail(email, { redirectTo: `${origin}/account?reset=1` });
  if (error && error.status === 429) return { error: "Too many emails were sent recently. Try again in a bit." };
  return { message: "If that email has an account, a link is on its way. Open it, then choose a new password." };
}
