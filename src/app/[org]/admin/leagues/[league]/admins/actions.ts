"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { logAdminAction } from "@/lib/activity";
import { cleanEmail, isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { accountByEmail, emailProblem, sendInviteEmail } from "@/lib/admin-invites";
import { createAdminClient } from "@/lib/supabase/server";
import type { AdminRole, FormState } from "@/lib/types";

/** Owner check that returns an error message instead of throwing. */
async function asOwner(leagueId: string) {
  const admin = await requireLeagueAdmin(leagueId);
  return admin.role === "owner" ? admin : null;
}
const NOT_OWNER = { error: "Only league owners can manage admins." };

async function ownerCount(leagueId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("league_admins")
    .select("user_id", { count: "exact", head: true })
    .eq("league_id", leagueId)
    .eq("role", "owner");
  return count ?? 0;
}

/**
 * Adds an admin or owner. Someone who already has a RecGames account is added right
 * away (and emailed a login link); anyone else gets an invite that adds them when
 * they sign up or log in with that email.
 */
export async function inviteAdmin(leagueId: string, _: FormState, formData: FormData): Promise<FormState> {
  const owner = await asOwner(leagueId);
  if (!owner) return NOT_OWNER;
  const email = cleanEmail(formData.get("email"));
  if (!email) return { error: "Enter a valid email." };
  const role: AdminRole = formData.get("role") === "owner" ? "owner" : "admin";
  const label = role === "owner" ? "an owner" : "an admin";

  const db = createAdminClient();
  const account = await accountByEmail(email);
  if (account) {
    const { data: existing } = await db
      .from("league_admins")
      .select("role")
      .eq("league_id", owner.league.id)
      .eq("user_id", account.id)
      .maybeSingle<{ role: AdminRole }>();
    if (existing) {
      return { error: `They're already ${existing.role === "owner" ? "an owner" : "an admin"} here. Change their role in the list above.` };
    }
    const { error } = await db.from("league_admins").insert({ league_id: owner.league.id, user_id: account.id, role });
    if (error) return { error: "Couldn't add them." };
    await db.from("league_invites").delete().eq("league_id", owner.league.id).eq("email", email);
    await logAdminAction(owner.league, owner.user, "admin_added", { detail: { email, role } });
    const emailError = await sendInviteEmail(email, { org: owner.org.slug, league: owner.league.slug });
    refresh();
    return emailError
      ? { message: `Added ${email} as ${label}. (The heads-up email didn't send: ${emailProblem(emailError)}.)` }
      : { message: `Added ${email} as ${label} and emailed them a link.` };
  }

  const { error } = await db.from("league_invites").upsert({ league_id: owner.league.id, email, role, invited_by: owner.user.id });
  if (error) return { error: "Couldn't save the invite." };
  await logAdminAction(owner.league, owner.user, "admin_invited", { detail: { email, role } });

  const emailError = await sendInviteEmail(email, { org: owner.org.slug, league: owner.league.slug });
  refresh();
  if (emailError) {
    return {
      error: `Invite saved, but the email didn't send (${emailProblem(emailError)}). They'll still be added when they sign up or log in with ${email}.`,
    };
  }
  return { message: `Invite sent to ${email}. They'll be ${label} once they sign up.` };
}

export async function resendInvite(leagueId: string, email: string): Promise<{ error?: string; message?: string }> {
  const owner = await asOwner(leagueId);
  if (!owner) return NOT_OWNER;
  const clean = cleanEmail(email);
  if (!clean) return { error: "Enter a valid email." };
  // Only for an invite that exists in this league
  const { data: invite } = await createAdminClient()
    .from("league_invites")
    .select("email")
    .eq("league_id", owner.league.id)
    .eq("email", clean)
    .maybeSingle();
  if (!invite) return { error: "There's no pending invite for that email." };
  const emailError = await sendInviteEmail(clean, { org: owner.org.slug, league: owner.league.slug });
  if (!emailError) await logAdminAction(owner.league, owner.user, "admin_invite_resent", { detail: { email: clean } });
  return emailError ? { error: emailProblem(emailError) } : { message: "Sent." };
}

export async function cancelInvite(leagueId: string, email: string): Promise<{ error?: string }> {
  const owner = await asOwner(leagueId);
  if (!owner) return NOT_OWNER;
  const clean = cleanEmail(email);
  if (!clean) return { error: "Enter a valid email." };
  await createAdminClient().from("league_invites").delete().eq("league_id", owner.league.id).eq("email", clean);
  await logAdminAction(owner.league, owner.user, "admin_invite_cancelled", { detail: { email: clean } });
  refresh();
  return {};
}

export async function setAdminRole(leagueId: string, userId: string, role: AdminRole): Promise<{ error?: string }> {
  const owner = await asOwner(leagueId);
  if (!owner) return NOT_OWNER;
  if (role !== "owner" && role !== "admin") return { error: "Unknown role." };
  if (!isUuid(userId)) return { error: "They're not an admin of this league." };
  if (role === "admin" && (await ownerCount(owner.league.id)) <= 1) {
    const { data } = await createAdminClient()
      .from("league_admins")
      .select("role")
      .eq("league_id", owner.league.id)
      .eq("user_id", userId)
      .single<{ role: AdminRole }>();
    if (data?.role === "owner") return { error: "A league needs at least one owner. Make someone else an owner first." };
  }
  const { data: changed, error } = await createAdminClient()
    .from("league_admins")
    .update({ role })
    .eq("league_id", owner.league.id)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return { error: "Couldn't change their role." };
  if (!changed?.length) return { error: "They're not an admin of this league." };
  await logAdminAction(owner.league, owner.user, "admin_role_changed", { detail: { user_id: userId, role } });
  refresh();
  return {};
}

export async function removeAdmin(leagueId: string, userId: string): Promise<{ error?: string }> {
  const owner = await asOwner(leagueId);
  if (!owner) return NOT_OWNER;
  if (!isUuid(userId)) return { error: "They're not an admin of this league." };
  const db = createAdminClient();
  const { data: target } = await db
    .from("league_admins")
    .select("role")
    .eq("league_id", owner.league.id)
    .eq("user_id", userId)
    .maybeSingle<{ role: AdminRole }>();
  if (!target) return { error: "They're not an admin of this league." };
  if (target.role === "owner" && (await ownerCount(owner.league.id)) <= 1) {
    return { error: "A league needs at least one owner. Make someone else an owner first." };
  }
  const { error } = await db.from("league_admins").delete().eq("league_id", owner.league.id).eq("user_id", userId);
  if (error) return { error: "Couldn't remove them." };
  await logAdminAction(owner.league, owner.user, "admin_removed", { detail: { user_id: userId } });
  if (userId === owner.user.id) redirect("/admin"); // removed yourself
  refresh();
  return {};
}
