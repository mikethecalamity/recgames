"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { changedKeys, FRESH_LEAGUE } from "@/lib/league-settings";
import { parsePrivacy } from "@/lib/privacy";
import { isUuid, cleanEmail } from "@/lib/accounts";
import { logOrgAction } from "@/lib/activity";
import { accountByEmail, emailProblem, sendInviteEmail } from "@/lib/admin-invites";
import { requireOrgAdmin, requireUser } from "@/lib/auth";
import { EMAIL_DOMAIN, noticeEmail, sendEmail } from "@/lib/email";
import { canCreateOrganization } from "@/lib/league-creators";
import { isContactRule, leagueAdminPath } from "@/lib/organizations";
import { RESERVED_LEAGUE_SLUGS } from "@/lib/reserved";
import { oneLine } from "@/lib/one-line";
import { text } from "@/lib/roster";
import { siteAdminEmails } from "@/lib/site-admin";
import { outboundOrigin } from "@/lib/site-url";
import { slugify } from "@/lib/slug";
import { createAdminClient } from "@/lib/supabase/server";
import type { AdminRole, FormState } from "@/lib/types";
import { askBeforeReuse, orgAddressProblem } from "@/lib/web-address";
import { parseSocials } from "@/lib/socials";

// Organization-level actions. Each re-checks who's asking; row-level security enforces it again in the database.

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const NOT_OWNER = { error: "Only organization owners can manage admins." };

/** New organization: its main league and first owner are created together (create_organization, secret key, after the checks). */
export async function createOrganization(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(await canCreateOrganization(user))) return { error: "RecGames is invite-only during the beta. Request access from the home page." };
  const name = text(fd, "name");
  const slug = slugify(text(fd, "slug") || name);
  if (!name) return { error: "Give your organization a name." };
  if (name.length > 100) return { error: "That name is too long." };
  const problem = await orgAddressProblem(slug);
  if (problem) return { error: problem };
  if (fd.get("sms_ack") !== "on") return { error: "Confirm that you understand people will get texts from RecGames." };

  const db = createAdminClient();
  const { data: id, error } = await db.rpc("create_organization", {
    p_name: name,
    p_slug: slug,
    p_owner: user.id,
    p_consent_by: user.id,
  });
  if (error || !id) {
    return { error: error?.code === "23505" ? `recgames.app/${slug} is already in use.` : "Couldn't create the organization." };
  }
  // An approval is good for one organization: the next one is requested and approved again
  if (user.email) await db.from("league_creators").delete().eq("email", user.email.toLowerCase());
  await logOrgAction(String(id), user, "org_created", { detail: { slug } });
  redirect(`/${slug}/admin`);
}

/** Says while typing whether an organization address is free (`orgId`: the organization asking to change to it). */
export async function checkOrgAddress(slug: string, orgId?: string): Promise<{ error?: string }> {
  const allowed = orgId === undefined ? await canCreateOrganization(await requireUser()) : await requireOrgAdmin(orgId);
  if (!allowed) return {};
  return { error: (await orgAddressProblem(String(slug), orgId)) ?? undefined };
}

/** Asks the site admins for a new web address. Fields: slug, reason (optional). One request at a time. */
export async function requestOrgAddress(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, user } = await requireOrgAdmin(orgId);
  const slug = slugify(text(fd, "slug"));
  const problem = await orgAddressProblem(slug, org.id);
  if (problem) return { error: problem };
  const reason = oneLine(fd.get("reason")).slice(0, 500);
  const { error } = await createAdminClient()
    .from("address_requests")
    .insert({ org_id: org.id, slug, reason: reason || null, requested_by: user.email ?? "" });
  if (error)
    return { error: error.code === "23505" ? "You already have a request waiting." : "Couldn't send that. Try again in a minute." };
  refresh();
  await logOrgAction(org.id, user, "org_address_requested", { detail: { slug } });

  // The request is saved and waits in the site admin console either way
  const origin = await outboundOrigin();
  if (origin) {
    const mail = noticeEmail({
      subject: `RecGames: ${org.name} wants a new web address`,
      lines: [`${org.name} (${user.email}) asks to change /${org.slug} to /${slug}.`, ...(reason ? [`Their reason: ${reason}`] : [])],
      link: `${origin}/system`,
      linkText: "Approve or decline",
    });
    const to = await siteAdminEmails();
    // One email a day per organization, however often a request is cancelled and sent again
    const day = new Date().toISOString().slice(0, 10);
    await Promise.all(
      to.map((email) =>
        sendEmail({
          from: `"RecGames" <noreply@${EMAIL_DOMAIN}>`,
          to: email,
          ...mail,
          idempotencyKey: `address-${org.id}-${day}-${email}`,
        }),
      ),
    );
  }
  return { message: "Sent." };
}

export async function cancelOrgAddress(orgId: string): Promise<{ error?: string }> {
  const { org } = await requireOrgAdmin(orgId);
  const { error } = await createAdminClient().from("address_requests").delete().eq("org_id", org.id);
  if (error) return { error: "Couldn't cancel it." };
  refresh();
  return {};
}

/** Organization settings. Fields: name, contact_rule, name_sort, facebook, instagram, tiktok. */
export async function saveOrgSettings(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const name = text(fd, "name");
  if (!name) return { error: "The organization needs a name." };
  if (name.length > 100) return { error: "That name is too long." };
  const rule = text(fd, "contact_rule");
  if (!isContactRule(rule)) return { error: "Pick what players need to give." };
  const socials = parseSocials((key) => fd.get(key));
  if ("error" in socials) return socials;
  // Empty ones wait for their column to land, so the rest still saves
  const typed = Object.fromEntries(Object.entries(socials.values).filter(([key, v]) => v !== null || key in org));
  const values = { name, contact_rule: rule, name_sort: fd.get("name_sort") === "last" ? "last" : "first", ...typed };
  const { error } = await supabase.from("organizations").update(values).eq("id", org.id);
  if (error?.code === "PGRST204") return { error: "Almost ready: try again in a minute." };
  if (error) return { error: "Couldn't save settings." };
  refresh();
  await logOrgAction(org.id, user, "org_settings_saved", { detail: { changed: changedKeys(org, values) } });
  return { message: "Saved." };
}

/** Turns multiple leagues on: the organization's one league gets its own name and address. Fields: name, slug. */
export async function startMultipleLeagues(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const picked = leagueFields(fd);
  if ("error" in picked) return picked;
  const { error } = await supabase.rpc("start_multiple_leagues", { p_org: org.id, p_name: picked.name, p_slug: picked.slug });
  if (error?.code === "23505") return { error: "One of your seasons uses that address. Pick another." };
  if (error) return { error: error.code === "55000" ? "Multiple leagues is already on." : "Couldn't turn it on." };
  await logOrgAction(org.id, user, "org_settings_saved", { detail: { multiple_leagues: true } });
  redirect(`/${org.slug}/admin`);
}

/** Back to one league: only when one is left. It takes the organization's own address again. */
export async function stopMultipleLeagues(orgId: string): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const { error } = await supabase.from("organizations").update({ multiple_leagues: false }).eq("id", org.id);
  if (error)
    return {
      error:
        error.code === "55000"
          ? "This organization has more than one league. Delete the others under Leagues first."
          : "Couldn't turn it off.",
    };
  refresh();
  await logOrgAction(org.id, user, "org_settings_saved", { detail: { multiple_leagues: false } });
  return {};
}

/** The trash can on a league. The database refuses the last league, and one with results or past seasons. */
export async function deleteLeague(orgId: string, leagueId: string): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name")
    .eq("id", leagueId)
    .eq("org_id", org.id)
    .maybeSingle<{ id: string; name: string }>();
  if (!league) return { error: "That league isn't available." };
  const { error } = await supabase.rpc("delete_league", { p_league: league.id });
  if (error) return { error: error.code === "55000" ? error.message : "Couldn't delete the league." };
  await logOrgAction(org.id, user, "league_deleted", { detail: { name: league.name } });
  refresh();
  return {};
}

/** A new league's name and address (from the name when it's empty). */
function leagueFields(fd: FormData): { name: string; slug: string } | { error: string } {
  const name = text(fd, "name");
  if (!name) return { error: "Give the league a name." };
  if (name.length > 100) return { error: "That name is too long." };
  const slug = slugify(text(fd, "slug") || name);
  if (!SLUG_PATTERN.test(slug) || slug.length > 60) return { error: "The address can only use lowercase letters, numbers and dashes." };
  if (RESERVED_LEAGUE_SLUGS.has(slug)) return { error: `"${slug}" is kept for the site. Pick another address.` };
  return { name, slug };
}

/** The organization's Privacy card. */
export async function saveOrgPrivacy(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const values = parsePrivacy(fd, "org");
  if (!values) return { error: "Couldn't save that." };
  const { error } = await supabase.from("organizations").update(values).eq("id", org.id);
  if (error?.code === "PGRST204") return { error: "Almost ready: try again in a minute." };
  if (error) return { error: "Couldn't save settings." };
  refresh();
  await logOrgAction(org.id, user, "org_settings_saved", { detail: { changed: changedKeys(org, values) } });
  return { message: "Saved." };
}

/** The lock button: a private organization is hidden from everyone but its admins. */
export async function setOrgPrivate(orgId: string, isPrivate: boolean): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (typeof isPrivate !== "boolean") return { error: "Couldn't save that." };
  const { error } = await supabase.from("organizations").update({ is_private: isPrivate }).eq("id", org.id);
  if (error) return { error: "Couldn't save that." };
  // One league: its privacy is the organization's, so the public sees exactly what this button says
  if (!org.multiple_leagues) {
    const { error: leagueError } = await supabase
      .from("leagues")
      .update({ is_private: isPrivate })
      .eq("org_id", org.id)
      .eq("is_main", true);
    if (leagueError) return { error: "Couldn't save that." };
  }
  refresh();
  await logOrgAction(org.id, user, "org_visibility", { detail: { is_private: isPrivate } });
  return {};
}

/** Another league in an organization that allows several. Fields: name, slug (optional, from the name). Goes to the league's dashboard. */
export async function createLeague(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!org.multiple_leagues) return { error: "Turn on multiple leagues in the organization settings first." };
  const picked = leagueFields(fd);
  if ("error" in picked) return picked;
  const { name, slug } = picked;
  const ask = await askBeforeReuse(supabase, org.id, slug, { kind: "league" }, fd);
  if (ask) return ask;

  const from = text(fd, "from");
  if (from && !isUuid(from)) return { error: "Pick a template or league to start from." };
  const values = { p_org: org.id, p_name: name, p_slug: slug };
  const { data, error } = from
    ? await supabase.rpc("create_league_from", { ...values, p_from: from })
    : await supabase.rpc("create_league", values);
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  if (error)
    return {
      error: error.code === "23505" ? "That address is taken, or a season or old link uses it." : "Couldn't create the league.",
    };
  await logOrgAction(org.id, user, "league_created", { detail: { league_id: data, name } });
  redirect(leagueAdminPath(org.slug, slug));
}

/** A league template, copied from a league or (league empty) from nothing. Fields: name, league. Opens it to change. */
export async function saveLeagueTemplate(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const name = text(fd, "name");
  if (!name) return { error: "Give the template a name." };
  if (name.length > 100) return { error: "That name is too long." };
  const leagueId = text(fd, "league");
  if (leagueId) {
    if (!isUuid(leagueId)) return { error: "Pick a league to copy." };
    const { data: league } = await supabase.from("leagues").select("id").eq("id", leagueId).eq("org_id", org.id).maybeSingle();
    if (!league) return { error: "That league isn't available." };
  }
  const { data: id, error } = leagueId
    ? await supabase.rpc("save_league_template", { p_league: leagueId, p_name: name })
    : await supabase.rpc("put_league_template", { p_org: org.id, p_template: null, p_name: name, p_settings: FRESH_LEAGUE });
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  if (error) return { error: "Couldn't create the template." };
  await logOrgAction(org.id, user, "league_template_saved", { detail: { name } });
  redirect(`/${org.slug}/admin/league-templates/${id}`);
}

export async function deleteLeagueTemplate(orgId: string, templateId: string): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!isUuid(templateId)) return { error: "That template isn't available." };
  const { data, error } = await supabase
    .from("league_templates")
    .delete()
    .eq("id", templateId)
    .eq("org_id", org.id)
    .select("name")
    .maybeSingle<{ name: string }>();
  if (error) return { error: "Couldn't delete the template." };
  if (data) await logOrgAction(org.id, user, "league_template_deleted", { detail: { name: data.name } });
  refresh();
  return {};
}

// ---------------------------------------------------------------------------------------------- organization admins

/** Owner check that returns an error message instead of throwing. */
async function asOwner(orgId: string) {
  const admin = await requireOrgAdmin(orgId);
  return admin.role === "owner" ? admin : null;
}

async function ownerCount(orgId: string): Promise<number> {
  const { count } = await createAdminClient()
    .from("org_admins")
    .select("user_id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("role", "owner");
  return count ?? 0;
}

/** Adds an org admin or owner (fields: email, role). Existing accounts are added at once; anyone else gets an invite. */
export async function inviteOrgAdmin(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const owner = await asOwner(orgId);
  if (!owner) return NOT_OWNER;
  const email = cleanEmail(fd.get("email"));
  if (!email) return { error: "Enter a valid email." };
  const role: AdminRole = fd.get("role") === "owner" ? "owner" : "admin";
  const label = role === "owner" ? "an owner" : "an admin";
  const { org, user } = owner;

  const db = createAdminClient();
  const account = await accountByEmail(email);
  if (account) {
    const { data: existing } = await db
      .from("org_admins")
      .select("role")
      .eq("org_id", org.id)
      .eq("user_id", account.id)
      .maybeSingle<{ role: AdminRole }>();
    if (existing) {
      return { error: `They're already ${existing.role === "owner" ? "an owner" : "an admin"} here. Change their role in the list above.` };
    }
    const { error } = await db.from("org_admins").insert({ org_id: org.id, user_id: account.id, role });
    if (error) return { error: "Couldn't add them." };
    await db.from("org_invites").delete().eq("org_id", org.id).eq("email", email);
    await logOrgAction(org.id, user, "org_admin_added", { detail: { email, role } });
    const emailError = await sendInviteEmail(email, { org: org.slug });
    refresh();
    return emailError
      ? { message: `Added ${email} as ${label}. (The heads-up email didn't send: ${emailProblem(emailError)}.)` }
      : { message: `Added ${email} as ${label} and emailed them a link.` };
  }

  const { error } = await db.from("org_invites").upsert({ org_id: org.id, email, role, invited_by: user.id });
  if (error) return { error: "Couldn't save the invite." };
  await logOrgAction(org.id, user, "org_admin_invited", { detail: { email, role } });
  const emailError = await sendInviteEmail(email, { org: org.slug });
  refresh();
  if (emailError) {
    return {
      error: `Invite saved, but the email didn't send (${emailProblem(emailError)}). They'll still be added when they sign up or log in with ${email}.`,
    };
  }
  return { message: `Invite sent to ${email}. They'll be ${label} once they sign up.` };
}

export async function resendOrgInvite(orgId: string, email: string): Promise<{ error?: string; message?: string }> {
  const owner = await asOwner(orgId);
  if (!owner) return NOT_OWNER;
  const clean = cleanEmail(email);
  if (!clean) return { error: "Enter a valid email." };
  const { data: invite } = await createAdminClient()
    .from("org_invites")
    .select("email")
    .eq("org_id", owner.org.id)
    .eq("email", clean)
    .maybeSingle();
  if (!invite) return { error: "There's no pending invite for that email." };
  const emailError = await sendInviteEmail(clean, { org: owner.org.slug });
  if (!emailError) await logOrgAction(owner.org.id, owner.user, "org_admin_invite_resent", { detail: { email: clean } });
  return emailError ? { error: emailProblem(emailError) } : { message: "Sent." };
}

export async function cancelOrgInvite(orgId: string, email: string): Promise<{ error?: string }> {
  const owner = await asOwner(orgId);
  if (!owner) return NOT_OWNER;
  const clean = cleanEmail(email);
  if (!clean) return { error: "Enter a valid email." };
  await createAdminClient().from("org_invites").delete().eq("org_id", owner.org.id).eq("email", clean);
  await logOrgAction(owner.org.id, owner.user, "org_admin_invite_cancelled", { detail: { email: clean } });
  refresh();
  return {};
}

export async function setOrgAdminRole(orgId: string, userId: string, role: AdminRole): Promise<{ error?: string }> {
  const owner = await asOwner(orgId);
  if (!owner) return NOT_OWNER;
  if (role !== "owner" && role !== "admin") return { error: "Unknown role." };
  if (!isUuid(userId)) return { error: "They're not an admin of this organization." };
  const db = createAdminClient();
  if (role === "admin" && (await ownerCount(owner.org.id)) <= 1) {
    const { data } = await db
      .from("org_admins")
      .select("role")
      .eq("org_id", owner.org.id)
      .eq("user_id", userId)
      .maybeSingle<{ role: AdminRole }>();
    if (data?.role === "owner") return { error: "An organization needs at least one owner. Make someone else an owner first." };
  }
  const { data: changed, error } = await db
    .from("org_admins")
    .update({ role })
    .eq("org_id", owner.org.id)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return { error: "Couldn't change their role." };
  if (!changed?.length) return { error: "They're not an admin of this organization." };
  await logOrgAction(owner.org.id, owner.user, "org_admin_role_changed", { detail: { user_id: userId, role } });
  refresh();
  return {};
}

export async function removeOrgAdmin(orgId: string, userId: string): Promise<{ error?: string }> {
  const owner = await asOwner(orgId);
  if (!owner) return NOT_OWNER;
  if (!isUuid(userId)) return { error: "They're not an admin of this organization." };
  const db = createAdminClient();
  const { data: target } = await db
    .from("org_admins")
    .select("role")
    .eq("org_id", owner.org.id)
    .eq("user_id", userId)
    .maybeSingle<{ role: AdminRole }>();
  if (!target) return { error: "They're not an admin of this organization." };
  if (target.role === "owner" && (await ownerCount(owner.org.id)) <= 1) {
    return { error: "An organization needs at least one owner. Make someone else an owner first." };
  }
  const { error } = await db.from("org_admins").delete().eq("org_id", owner.org.id).eq("user_id", userId);
  if (error) return { error: "Couldn't remove them." };
  await logOrgAction(owner.org.id, owner.user, "org_admin_removed", { detail: { user_id: userId } });
  if (userId === owner.user.id) redirect("/admin"); // removed yourself
  refresh();
  return {};
}
