"use server";

import { emailWayIn } from "@/lib/admin-invites";

import { createClient as createStatelessClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { NO_SITE_URL, outboundOrigin } from "@/lib/site-url";
import { cleanEmail, deleteBlocker, isUuid, leaguePlace, orgPlace } from "@/lib/accounts";
import { requireSiteAdmin, settingsSiteAdmins } from "@/lib/site-admin";
import { supabasePublishableKey, supabaseUrl } from "@/lib/supabase/env";
import { createAdminClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";
import { logOrgAction } from "@/lib/activity";
import { EMAIL_DOMAIN, noticeEmail, sendEmail } from "@/lib/email";
import { orgAddressProblem } from "@/lib/web-address";

/** Adds a site admin and emails them a login link to the Site admin dashboard. */
export async function addSiteAdmin(_: FormState, formData: FormData): Promise<FormState> {
  const me = await requireSiteAdmin();
  const email = cleanEmail(formData.get("email"));
  if (!email) return { error: "Enter a valid email." };
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };

  const db = createAdminClient();
  const { error } = await db.from("site_admins").insert({ email, added_by: me.email?.toLowerCase() ?? null });
  if (error?.code === "23505") return { error: `${email} is already a site admin.` };
  if (error) return { error: "Couldn't add them." };

  const problem = await emailWayIn(email, "system");
  refresh();
  if (problem) {
    const why = /rate limit/i.test(problem)
      ? "too many emails were sent in the last hour"
      : /not authorized/i.test(problem)
        ? "Supabase's built-in email only reaches your Supabase team until custom email (SMTP) is set up"
        : problem;
    return { message: `Added ${email}, but the login email didn't send (${why}). They can log in at /admin/login with that email.` };
  }
  return { message: `Added ${email} and emailed them a login link.` };
}

/** Removes an invited site admin (people in the SITE_ADMIN_EMAILS setting can't be removed here). */
export async function removeSiteAdmin(email: string): Promise<{ error?: string }> {
  await requireSiteAdmin();
  email = String(email).trim().toLowerCase();
  if (settingsSiteAdmins().includes(email)) return { error: "That email is in the SITE_ADMIN_EMAILS setting. Remove it there." };
  const db = createAdminClient();
  const { count } = await db.from("site_admins").select("email", { count: "exact", head: true });
  if ((count ?? 0) <= 1) return { error: "There has to be at least one site admin." };
  const { error } = await db.from("site_admins").delete().eq("email", email).eq("from_settings", false);
  if (error) return { error: "Couldn't remove them." };
  refresh();
  return {};
}

/** Marks a contact message resolved, or reopens it. */
export async function setMessageStatus(id: string, resolved: boolean): Promise<{ error?: string }> {
  const me = await requireSiteAdmin();
  if (!isUuid(id)) return { error: "Couldn't update it." };
  const { error } = await createAdminClient()
    .from("contact_messages")
    .update(
      resolved
        ? { status: "resolved", resolved_at: new Date().toISOString(), resolved_by: me.email ?? null }
        : { status: "open", resolved_at: null, resolved_by: null },
    )
    .eq("id", id);
  if (error) return { error: "Couldn't update it." };
  refresh();
  return {};
}

/** Deletes an account, unless it's yours, a site admin's, or the only owner of an organization or league. */
export async function deleteAccount(userId: string): Promise<{ error?: string }> {
  const me = await requireSiteAdmin();
  if (!isUuid(userId)) return { error: "That account doesn't exist anymore." };
  const db = createAdminClient();
  const [{ data: target }, { data: owners }, { data: leagues }, { data: siteAdmins }, { data: orgOwners }, { data: orgs }] =
    await Promise.all([
      db.auth.admin.getUserById(userId),
      db.from("league_admins").select("league_id, user_id").eq("role", "owner").returns<{ league_id: string; user_id: string }[]>(),
      db
        .from("leagues")
        .select("id, name, slug, org:organizations(slug)")
        .returns<{ id: string; name: string; slug: string; org: { slug: string } }[]>(),
      db.from("site_admins").select("email").returns<{ email: string }[]>(),
      db.from("org_admins").select("org_id, user_id").eq("role", "owner").returns<{ org_id: string; user_id: string }[]>(),
      db.from("organizations").select("id, name, slug").returns<{ id: string; name: string; slug: string }[]>(),
    ]);
  const user = target?.user;
  if (!user) return { error: "That account doesn't exist anymore." };
  const ownerMap = new Map<string, string[]>();
  for (const o of owners ?? []) ownerMap.set(o.league_id, [...(ownerMap.get(o.league_id) ?? []), o.user_id]);
  // Organizations count like leagues: an account can't be deleted while it's the only owner of one
  for (const o of orgOwners ?? []) ownerMap.set(o.org_id, [...(ownerMap.get(o.org_id) ?? []), o.user_id]);
  const blocked = deleteBlocker(
    { id: user.id, email: user.email ?? "" },
    {
      me: me.id,
      siteAdminEmails: new Set([...(siteAdmins ?? []).map((s) => s.email.toLowerCase()), ...settingsSiteAdmins()]),
      owners: ownerMap,
      places: new Map([
        ...(leagues ?? []).map((l) => [l.id, leaguePlace(l)] as const),
        ...(orgs ?? []).map((o) => [o.id, orgPlace(o)] as const),
      ]),
    },
  );
  if (blocked) return { error: blocked.text };

  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) return { error: `Couldn't delete it: ${error.message}` };
  await db.from("site_admin_log").insert({ email: me.email ?? "", action: `deleted the account ${user.email ?? user.id}` });
  refresh();
  return {};
}

/**
 * Emails an account a reset link (same as Forgot password): it logs them in and
 * opens their account page to choose a new password.
 */
export async function sendAccountPasswordReset(userId: string): Promise<{ error?: string; message?: string }> {
  const me = await requireSiteAdmin();
  if (!isUuid(userId)) return { error: "That account has no email." };
  const db = createAdminClient();
  const { data } = await db.auth.admin.getUserById(userId);
  const email = data?.user?.email;
  if (!email) return { error: "That account has no email." };
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const { error } = await createStatelessClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false },
  }).auth.resetPasswordForEmail(email, { redirectTo: `${origin}/account?reset=1` });
  if (error) {
    const why =
      /rate limit/i.test(error.message) || error.status === 429
        ? "too many emails were sent recently, try again in a bit"
        : /not authorized/i.test(error.message)
          ? "Supabase's built-in email only reaches your Supabase team until custom email (SMTP) is set up"
          : error.message;
    return { error: `The email didn't send: ${why}.` };
  }
  await db.from("site_admin_log").insert({ email: me.email ?? "", action: `sent a password reset to ${email}` });
  return { message: `Reset link sent to ${email}.` };
}

/**
 * Approves a "Request access" message: the person may create leagues, and gets
 * an email to sign up (or a login link if they already have an account). The
 * message is marked resolved.
 */
export async function approveAccessRequest(messageId: string): Promise<{ error?: string; message?: string }> {
  const me = await requireSiteAdmin();
  if (!isUuid(messageId)) return { error: "That isn't an access request." };
  const db = createAdminClient();
  const { data: msg } = await db
    .from("contact_messages")
    .select("id, email, topic")
    .eq("id", messageId)
    .maybeSingle<{ id: string; email: string; topic: string }>();
  if (!msg || msg.topic !== "access") return { error: "That isn't an access request." };
  const email = msg.email.toLowerCase();
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };

  const { error: approveError } = await db
    .from("league_creators")
    .upsert({ email, approved_by: me.email?.toLowerCase() ?? null, approved_at: new Date().toISOString() });
  if (approveError) return { error: "Couldn't approve them." };

  // On to starting their organization
  const problem = await emailWayIn(email, "admin");
  await db
    .from("contact_messages")
    .update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: me.email ?? null })
    .eq("id", msg.id);
  await db.from("site_admin_log").insert({ email: me.email ?? "", action: `approved league access for ${email}` });
  refresh();
  if (problem)
    return { message: `Approved ${email}, but the email didn't send (${problem}). They can log in at /admin/login with that email.` };
  return { message: `Approved and emailed ${email}.` };
}

/** Approves or declines an organization's request for a new web address, and emails whoever asked. */
export async function decideOrgAddress(orgId: string, slug: string, approve: boolean): Promise<{ error?: string; message?: string }> {
  const me = await requireSiteAdmin();
  if (!isUuid(orgId)) return { error: "That request is gone." };
  const db = createAdminClient();
  const { data: req } = await db
    .from("address_requests")
    .select("slug, requested_by, org:organizations(name, slug)")
    .eq("org_id", orgId)
    .maybeSingle<{ slug: string; requested_by: string; org: { name: string; slug: string } }>();
  if (!req || req.slug !== slug) return { error: "That request changed or was cancelled. Reload to see it." };
  if (approve) {
    const problem = await orgAddressProblem(slug, orgId);
    if (problem) return { error: problem };
    const { error } = await db.rpc("approve_org_address", { p_org: orgId, p_slug: slug });
    if (error) return { error: error.code === "23505" ? "That address is already in use." : "Couldn't change the address." };
    await logOrgAction(orgId, me, "org_address_changed", { detail: { from: req.org.slug, slug } });
  } else {
    const { error } = await db.from("address_requests").delete().eq("org_id", orgId).eq("slug", slug);
    if (error) return { error: "Couldn't decline it." };
  }
  await db.from("site_admin_log").insert({
    email: me.email ?? "",
    league_name: req.org.name,
    action: approve ? "changed" : "declined a new address for",
    path: `/${req.org.slug} to /${slug}`,
  });
  refresh();

  const done = approve ? `${req.org.name} is now at recgames.app/${slug}.` : "Declined.";
  const origin = await outboundOrigin();
  if (!origin) return { message: `${done} No email was sent: ${NO_SITE_URL}` };
  const sent = await sendEmail({
    from: `"RecGames" <noreply@${EMAIL_DOMAIN}>`,
    to: req.requested_by,
    ...noticeEmail(
      approve
        ? {
            subject: `${req.org.name} has a new web address`,
            lines: [`${req.org.name} is now at recgames.app/${slug}.`, "Links to the old address still work."],
            link: `${origin}/${slug}`,
            linkText: "Open your page",
          }
        : {
            subject: "About your web address request",
            lines: [`We didn't change ${req.org.name}'s address to recgames.app/${slug}. It's still recgames.app/${req.org.slug}.`],
            link: `${origin}/contact`,
            linkText: "Ask us about it",
          },
    ),
  });
  return { message: !sent.error ? done : `${done} The email to ${req.requested_by} didn't send.` };
}
