"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { welcomePath } from "@/lib/organizations";
import { passwordIsRight, recentEmailLinkLogin } from "@/lib/recent-login";
import { NO_SITE_URL, outboundOrigin } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";
import { accountFullName, parseAccountName } from "@/lib/account-name";
import { typedNameMatches } from "@/lib/accounts";
import { deleteAccountStatus } from "@/lib/account-deletion";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * The new password from a form, and the name with it if there is one. An error fit to show, or null once saved. Just in
 * from an email link (invite, reset): no old password needed. Otherwise the current one is.
 */
async function savePassword(formData: FormData, name?: { first: string; last: string }): Promise<string | null> {
  const user = await requireUser();
  const password = String(formData.get("password") ?? "");
  if (!(await recentEmailLinkLogin()) && !(await passwordIsRight(user.email ?? "", String(formData.get("current") ?? "")))) {
    return name
      ? "It's been over an hour since you opened the link. Ask for a new one with Forgot password."
      : "Your current password isn't right.";
  }
  if (password.length < 8) return "Use at least 8 characters.";
  if (password !== String(formData.get("confirm") ?? "")) return "The two new passwords don't match.";
  const supabase = await createClient();
  const data = name && { first_name: name.first, last_name: name.last };
  let { error } = await supabase.auth.updateUser({ password, ...(data && { data }) });
  // They typed the password they already have, so only the name is missing
  if (data && error && /different from the old/i.test(error.message)) ({ error } = await supabase.auth.updateUser({ data }));
  if (!error) return null;
  if (/different from the old/i.test(error.message)) return "That's already your password.";
  if (/reauthenticat/i.test(error.message)) return "For security, log out and back in, then set your password right away.";
  if (/weak|pwned|leaked/i.test(error.message)) return "That password is too easy to guess. Try a longer one.";
  return error.message;
}

/** Create your account, from an invite: name and password together, then on to what they were invited to. */
export async function createAccount(_: FormState, formData: FormData): Promise<FormState> {
  const name = parseAccountName(formData.get("first_name"), formData.get("last_name"));
  if ("error" in name) return { error: name.error };
  const error = await savePassword(formData, name);
  if (error) return { error };
  redirect(welcomePath(formData.get("welcome")) ?? "/admin");
}

/** Sets or changes the signed-in user's password. */
export async function setPassword(_: FormState, formData: FormData): Promise<FormState> {
  const error = await savePassword(formData);
  if (error) return { error };
  // From a "Forgot password" email: log out and back to the login page to use the new password
  if (formData.get("reset") === "1") {
    const supabase = await createClient();
    const email = (await supabase.auth.getUser()).data.user?.email ?? "";
    await supabase.auth.signOut();
    redirect(`/admin/login?reset=done&email=${encodeURIComponent(email)}`);
  }
  return { message: "Password saved. You can now log in with your email and password." };
}

/** Saves the signed-in user's first and last name (shown on Activity and Admins). */
export async function saveAccountName(_: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const name = parseAccountName(formData.get("first_name"), formData.get("last_name"));
  if ("error" in name) return { error: name.error };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ data: { first_name: name.first, last_name: name.last } });
  if (error) return { error: "Couldn't save your name." };
  // Sent here to add it before using the admin pages: back to them
  if (formData.get("then") === "admin") redirect("/admin");
  return { message: "Saved." };
}

/** Deletes the signed-in account after they type their name (or email, if they never gave a name). */
export async function deleteMyAccount(typed: string, current = ""): Promise<{ error?: string }> {
  const user = await requireUser();
  const expected = accountFullName(user) ?? user.email ?? "";
  if (!typedNameMatches(typed, expected)) return { error: "Type it exactly as shown." };
  if (!(await recentEmailLinkLogin()) && !(await passwordIsRight(user.email ?? "", current))) {
    return { error: "Your password isn't right." };
  }
  const status = await deleteAccountStatus(user);
  if (status.siteAdmin) return { error: "Site admin accounts can't be deleted here." };
  if (status.soleOwner.length) return { error: "Make someone else an owner of your organizations and leagues first." };

  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  const { error } = await createAdminClient().auth.admin.deleteUser(user.id);
  if (error) return { error: "Couldn't delete your account. Try again, or contact us." };
  redirect("/?deleted=1");
}

/** Starts an email change: Supabase emails a confirmation link (the email changes once it's clicked). */
export async function changeEmail(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email." };
  if (email === user.email?.toLowerCase()) return { error: "That's already your email." };
  if (!(await recentEmailLinkLogin()) && !(await passwordIsRight(user.email ?? "", String(formData.get("current") ?? "")))) {
    return { error: "Your current password isn't right." };
  }
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ email }, { emailRedirectTo: `${origin}/account?email=changed` });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) return { error: "Another account already uses that email." };
    if (/rate limit/i.test(error.message) || error.status === 429)
      return { error: "Too many emails were sent recently. Try again in a bit." };
    return { error: "Couldn't start the email change." };
  }
  return { message: `Check ${email} for a link to confirm it. Your email stays ${user.email} until you do.` };
}
