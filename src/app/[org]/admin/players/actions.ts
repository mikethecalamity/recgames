"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { logOrgAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireOrgStaff } from "@/lib/auth";
import { contactClashes, emailKey, phoneKey } from "@/lib/contact-keys";
import { normalizePhone } from "@/lib/games/team-import";
import { findPlayerMatches, type NameMatch, type NamedPlayer } from "@/lib/name-match";
import { contactRuleError } from "@/lib/organizations";
import { PHOTO_BUCKET, sourcePath } from "@/lib/photos";
import {
  dropRejected,
  importChanges,
  readPlayersCsv,
  type CurrentPlayer,
  type ImportedPlayer,
  type PlayerChanges,
} from "@/lib/player-import";
import { createPlayer, emailOwner, playerInOrg, readContact } from "@/lib/roster";
import { diffSettings } from "@/lib/setting-changes";
import { slugify, uniqueSlug } from "@/lib/slug";
import { createAdminClient } from "@/lib/supabase/server";
import { fieldValuesOf, type CustomField, type FieldValues, type FormState, type Player } from "@/lib/types";

// Players belong to the organization. Its admins and the admins of any of its leagues may change them (requireOrgStaff);
// the actions that save one player check the organization's contact rule (phone or email, one of them, or both).
// Every action takes the organization's id first.

type Admin = Awaited<ReturnType<typeof requireOrgStaff>>;

export async function addPlayer(orgId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  const parsed = readContact(fd, org.contact_rule);
  if ("error" in parsed) return parsed;
  const made = await createPlayer(supabase, org.id, parsed.contact);
  if ("error" in made) return made;
  await logOrgAction(org.id, user, "player_added", { detail: { player_id: made.id } });
  refresh();
  return { message: `Added ${parsed.contact.first_name} ${parsed.contact.last_name}`.trim() + "." };
}

export async function savePlayer(orgId: string, playerId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (!(await playerInOrg(supabase, org.id, playerId))) return { error: "That player isn't in this organization." };
  const parsed = readContact(fd, org.contact_rule);
  if ("error" in parsed) return parsed;
  const c = parsed.contact;
  if (c.email && (await emailOwner(supabase, org.id, c.email, playerId)))
    return { error: `Someone else in this organization already has the email ${c.email}.` };

  const { error } = await supabase
    .from("players")
    .update({ first_name: c.first_name, last_name: c.last_name, active: fd.get("active") === "on" })
    .eq("id", playerId)
    .eq("org_id", org.id);
  if (error) return { error: "Couldn't save the player." };
  const { error: ce } = await supabase.from("player_contacts").upsert({ player_id: playerId, email: c.email, phone: c.phone });
  if (ce)
    return {
      error:
        ce.code === "23505" ? `Someone else in this organization already has the email ${c.email}.` : "Couldn't save their contact info.",
    };
  await logOrgAction(org.id, user, "player_saved", { detail: { player_id: playerId } });
  refresh();
  return { message: "Saved." };
}

/** Custom field values are staff-only, so they live in their own table (the org_id is filled in from the player). */
async function saveFieldValues({ supabase }: Admin, rows: { player_id: string; values: FieldValues }[]) {
  if (!rows.length) return true;
  const { error } = await supabase.from("player_field_values").upsert(rows, { onConflict: "player_id" });
  return !error;
}

async function orgFields({ org, supabase }: Admin): Promise<CustomField[]> {
  const { data } = await supabase.from("custom_fields").select("*").eq("org_id", org.id).returns<CustomField[]>();
  return data ?? [];
}

/** A player's details as the Activity page lists them ("Email: a → b") */
async function playerState({ org, supabase }: Admin, id: string, fields: CustomField[]): Promise<Record<string, string> | null> {
  const { data } = await supabase
    .from("players")
    .select("first_name, last_name, slug, player_field_values(values), player_contacts(email, phone)")
    .eq("id", id)
    .eq("org_id", org.id)
    .maybeSingle<{
      first_name: string;
      last_name: string;
      slug: string;
      player_field_values: { values: FieldValues } | null;
      player_contacts: { email: string | null; phone: string | null } | { email: string | null; phone: string | null }[] | null;
    }>();
  if (!data) return null;
  const c = Array.isArray(data.player_contacts) ? data.player_contacts[0] : data.player_contacts;
  return stateOf(data.first_name, data.last_name, c?.email ?? null, c?.phone ?? null, fieldValuesOf(data), fields, data.slug);
}

function stateOf(
  first: string,
  last: string,
  email: string | null,
  phone: string | null,
  values: Record<string, unknown>,
  fields: CustomField[],
  slug?: string,
): Record<string, string> {
  return {
    "First name": first,
    "Last name": last,
    Email: email ?? "",
    Phone: phone ?? "",
    ...Object.fromEntries(fields.map((f) => [f.name, values[f.id] === undefined || values[f.id] === null ? "" : String(values[f.id])])),
    ...(slug !== undefined ? { "Page address": slug } : {}),
  };
}

const fullName = (first: string, last: string) => `${first} ${last}`.trim();

async function orgPlayers({ org, supabase }: Admin): Promise<NamedPlayer[]> {
  const { data } = await supabase.from("players").select("slug, first_name, last_name").eq("org_id", org.id).returns<NamedPlayer[]>();
  return data ?? [];
}

/** Keeps only known fields, with values of the right type. Empty values are dropped. */
function cleanFieldValues(fields: CustomField[], raw: Record<string, unknown>): { values: FieldValues } | { error: string } {
  const values: FieldValues = {};
  for (const field of fields) {
    const v = raw[field.id];
    if (v === undefined || v === null || String(v).trim() === "") continue;
    const s = String(v).trim();
    if (field.type === "number") {
      const n = Number(s);
      if (!Number.isFinite(n)) return { error: `${field.name} must be a number.` };
      values[field.id] = n;
    } else if (field.type === "choice") {
      if (!field.options.includes(s)) return { error: `${field.name} must be one of ${field.options.join(", ")}.` };
      values[field.id] = s;
    } else {
      values[field.id] = s;
    }
  }
  return { values };
}

function cleanEmail(email: string | undefined): { email: string | null } | { error: string } {
  const e = (email ?? "").trim().toLowerCase();
  if (!e) return { email: null };
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? { email: e } : { error: "That email doesn't look right." };
}

/** Phones are stored as 10 digits. */
function cleanPhone(phone: string | undefined): { phone: string | null } | { error: string } {
  const p = (phone ?? "").trim();
  if (!p) return { phone: null };
  const n = normalizePhone(p);
  return n ? { phone: n } : { error: "Phones need 10 digits." };
}

const cleanLast = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const tooLong = (...names: string[]) => names.some((n) => n.length > 80);

export type PlayerRowInput = {
  id?: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  field_values: Record<string, string>;
  /** Set after the admin says "yes, this is a new person" despite a similar name. */
  confirmedNew?: boolean;
};
export type SavePlayerResult =
  | { id: string; slug: string; error?: never; possibleMatches?: never }
  | { error: string; id?: never; slug?: never; possibleMatches?: never }
  /** Not saved: similar names exist. Ask, then resend with confirmedNew. */
  | { possibleMatches: NameMatch[]; id?: never; slug?: never; error?: never };

/** Creates (no id) or updates one player from the bulk-edit table. */
export async function savePlayerRow(orgId: string, input: PlayerRowInput): Promise<SavePlayerResult> {
  const admin = await requireOrgStaff(orgId);
  const { org, supabase } = admin;
  if (input.id && !isUuid(input.id)) return { error: "Player not found." };

  const first = cleanLast(input.first_name);
  const last = cleanLast(input.last_name);
  if (!first) return { error: "First name is required." };
  if (tooLong(first, last)) return { error: "That name is too long." };
  const fields = await orgFields(admin);
  const fv = cleanFieldValues(fields, input.field_values ?? {});
  if ("error" in fv) return { error: fv.error };
  const em = cleanEmail(input.email);
  if ("error" in em) return { error: em.error };
  const ph = cleanPhone(input.phone);
  if ("error" in ph) return { error: ph.error };
  const ruleError = contactRuleError(org.contact_rule, { email: em.email, phone: ph.phone });
  if (ruleError) return { error: ruleError };
  // New player: anyone with the same email or phone (or a similar name) might be them, so ask first
  if (!input.id && !input.confirmedNew) {
    const possibleMatches = findPlayerMatches(first, last, em.email, ph.phone, await currentPlayers(admin));
    if (possibleMatches.length) return { possibleMatches };
  }
  const taken = await contactTaken(admin, input.id ?? null, em.email, ph.phone);
  if (taken) return { error: taken };

  const row = { first_name: first, last_name: last };
  const before = input.id ? await playerState(admin, input.id, fields) : null;
  if (input.id && !before) return { error: "That player isn't in this organization." };
  let player: Pick<Player, "id" | "slug">;

  if (input.id) {
    const { data, error } = await supabase
      .from("players")
      .update(row)
      .eq("id", input.id)
      .eq("org_id", org.id)
      .select("id, slug")
      .single<Player>();
    if (error) return { error: "Couldn't save." };
    player = data;
  } else {
    const newSlug = uniqueSlug(
      slugify(first, last),
      (await orgPlayers(admin)).map((p) => p.slug),
    );
    const { data, error } = await supabase
      .from("players")
      .insert({ ...row, slug: newSlug, org_id: org.id })
      .select("id, slug")
      .single<Player>();
    if (error) return { error: error.code === "23505" ? "Someone just added that name. Try again." : "Couldn't add the player." };
    player = data;
  }

  if (!(await saveFieldValues(admin, [{ player_id: player.id, values: fv.values }])))
    return { error: "Saved, but couldn't save the custom fields." };
  const { error: contactError } = await supabase.from("player_contacts").upsert({ player_id: player.id, email: em.email, phone: ph.phone });
  if (contactError) {
    return {
      error:
        contactError.code === "23505"
          ? `Saved, but not the contact info: someone else has that email.`
          : "Saved, but couldn't save the contact info.",
    };
  }

  const name = fullName(first, last);
  if (before) {
    const changes = diffSettings(before, stateOf(first, last, em.email, ph.phone, fv.values, fields));
    if (changes.length) await logOrgAction(org.id, admin.user, "player_edited", { detail: { name, player_id: player.id, changes } });
  } else {
    await logOrgAction(org.id, admin.user, "player_added", { detail: { name, player_id: player.id } });
  }
  return { id: player.id, slug: player.slug };
}

/**
 * Adding someone who's already in the organization (e.g. a player whose info was deleted but who's still on past
 * rosters): this row's info goes onto that player instead, and they're active again.
 */
export async function reattachPlayer(orgId: string, existingSlug: string, input: PlayerRowInput): Promise<SavePlayerResult> {
  const { org, supabase } = await requireOrgStaff(orgId);
  const { data: existing } = await supabase
    .from("players")
    .select("id")
    .eq("org_id", org.id)
    .eq("slug", String(existingSlug))
    .maybeSingle<{ id: string }>();
  if (!existing) return { error: "That player isn't in this organization anymore." };
  const saved = await savePlayerRow(orgId, { ...input, id: existing.id });
  if (saved.error || saved.possibleMatches) return saved;
  await supabase.from("players").update({ active: true }).eq("id", existing.id).eq("org_id", org.id);
  return saved;
}

/**
 * Deletes a player. One who's on a team or is an official can't leave a hole in past seasons, so only their personal
 * info goes: email, phone, photo and custom fields; their name stays there and they're marked inactive. Anyone else is
 * deleted completely.
 */
export async function deletePlayer(orgId: string, id: string): Promise<{ error?: string; kept?: boolean }> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (!isUuid(id)) return { error: "Player not found." };
  const { data: player } = await supabase
    .from("players")
    .select("photo_path, first_name, last_name")
    .eq("id", id)
    .eq("org_id", org.id)
    .maybeSingle<Player>();
  if (!player) return { error: "Player not found." };
  const name = fullName(player.first_name, player.last_name);
  const removePhoto = async () => {
    if (player.photo_path) {
      await createAdminClient()
        .storage.from(PHOTO_BUCKET)
        .remove([player.photo_path, sourcePath(player.photo_path)]);
    }
  };

  const [{ count: teams, error: teamsError }, { count: officials, error: officialsError }] = await Promise.all([
    supabase.from("team_players").select("player_id", { count: "exact", head: true }).eq("player_id", id),
    supabase.from("officials").select("id", { count: "exact", head: true }).eq("player_id", id),
  ]);
  // Not knowing whether they're on a roster must never fall through to deleting them outright
  if (teamsError || officialsError) return { error: "Couldn't delete." };
  if (!teams && !officials) {
    const { error } = await supabase.from("players").delete().eq("id", id).eq("org_id", org.id);
    if (error) return { error: "Couldn't delete." };
    await removePhoto();
    await logOrgAction(org.id, user, "player_removed", { detail: { name } });
    refresh();
    return {};
  }

  // On a roster: keep the name there, drop everything personal
  const { error: clearError } = await supabase
    .from("players")
    .update({ photo_path: null, photo_crop: null, active: false })
    .eq("id", id)
    .eq("org_id", org.id);
  if (clearError) return { error: "Couldn't remove their info." };
  const [{ error: contactsError }, { error: valuesError }] = await Promise.all([
    supabase.from("player_contacts").delete().eq("player_id", id),
    supabase.from("player_field_values").delete().eq("player_id", id),
  ]);
  if (contactsError || valuesError) return { error: "Couldn't remove their info." };
  await removePhoto();
  await logOrgAction(org.id, user, "player_removed", { detail: { name, kept: true } });
  refresh();
  return { kept: true };
}

export type ImportPreview = {
  errors: string[];
  warnings: string[];
  added: string[];
  /** Existing players the file changes: only the differing values, before → after */
  changed: PlayerChanges[];
  /** Existing players in the file with nothing different */
  unchanged: number;
  /** New rows whose names look like existing players; the admin answers each. */
  duplicates: { line: number; name: string; matches: NameMatch[] }[];
};

function displayName(p: { first_name?: string; last_name?: string; slug: string }) {
  return [p.first_name, p.last_name].filter(Boolean).join(" ") || p.slug;
}

/** The organization's players with their contact info, for comparing an import against. */
async function currentPlayers(admin: Admin): Promise<CurrentPlayer[]> {
  const { data } = await admin.supabase
    .from("players")
    .select("slug, first_name, last_name, player_field_values(values), player_contacts(email, phone)")
    .eq("org_id", admin.org.id)
    .returns<
      (Omit<CurrentPlayer, "email" | "phone" | "field_values"> & {
        player_contacts: { email: string | null; phone: string | null } | null;
        player_field_values: { values: FieldValues } | null;
      })[]
    >();
  return (data ?? []).map((p) => ({
    ...p,
    field_values: fieldValuesOf(p),
    email: p.player_contacts?.email ?? null,
    phone: p.player_contacts?.phone ?? null,
  }));
}

/** Who else in the organization already has this email or phone (one of each per player). */
async function contactTaken(admin: Admin, playerId: string | null, email: string | null, phone: string | null): Promise<string | null> {
  if (!emailKey(email) && !phoneKey(phone)) return null;
  const { data } = await admin.supabase
    .from("players")
    .select("id, first_name, last_name, player_contacts(email, phone)")
    .eq("org_id", admin.org.id)
    .returns<
      { id: string; first_name: string; last_name: string; player_contacts: { email: string | null; phone: string | null } | null }[]
    >();
  for (const c of data ?? []) {
    if (c.id === playerId) continue;
    const name = fullName(c.first_name, c.last_name);
    if (emailKey(email) && emailKey(c.player_contacts?.email) === emailKey(email))
      return `${name} already has that email. Each player needs their own.`;
    if (phoneKey(phone) && phoneKey(c.player_contacts?.phone) === phoneKey(phone))
      return `${name} already has that phone number. Each player needs their own.`;
  }
  return null;
}

/** One email and phone per player in an organization: problems the import would cause. */
function importClashes(players: ImportedPlayer[], current: CurrentPlayer[]): string[] {
  const bySlug = new Map(current.map((c) => [c.slug, c]));
  const inFile = new Set(players.map((p) => p.slug));
  const name = (first?: string, last?: string) => `${first ?? ""} ${last ?? ""}`.trim();
  return contactClashes(
    players.map((p) => {
      const c = bySlug.get(p.slug);
      return {
        slug: p.slug,
        name: name(p.first_name ?? c?.first_name, p.last_name ?? c?.last_name),
        email: p.email ?? c?.email ?? null,
        phone: p.phone ?? c?.phone ?? null,
      };
    }),
    current
      .filter((c) => !inFile.has(c.slug))
      .map((c) => ({ slug: c.slug, name: name(c.first_name, c.last_name), email: c.email, phone: c.phone })),
  );
}

/** Reads the file and cleans emails and phones the way the database stores them (lowercase; 10 digits). */
function readImport(csv: string, fields: CustomField[], current: CurrentPlayer[], sameAs: Record<number, string>) {
  const read = readPlayersCsv(csv, fields, current, sameAs);
  const errors = [...read.errors];
  const players = read.players.map((p) => {
    const next = { ...p };
    const who = displayName(p);
    if (p.email !== undefined) {
      const e = cleanEmail(p.email);
      if ("error" in e) errors.push(`Line ${p.line}: ${who}: that email doesn't look right.`);
      else next.email = e.email ?? undefined;
    }
    if (p.phone !== undefined) {
      const ph = cleanPhone(p.phone);
      if ("error" in ph) errors.push(`Line ${p.line}: ${who}: phones need 10 digits.`);
      else next.phone = ph.phone ?? undefined;
    }
    if (tooLong(p.first_name ?? "", p.last_name ?? "")) errors.push(`Line ${p.line}: ${who}: that name is too long.`);
    return next;
  });
  return { players, errors, warnings: read.warnings };
}

/**
 * Reads the CSV and reports what importing it would do, without changing
 * anything: new players, and before → after for every value that changes.
 */
export async function previewImport(orgId: string, csv: string, sameAs: Record<number, string> = {}): Promise<ImportPreview> {
  const admin = await requireOrgStaff(orgId);
  const fields = await orgFields(admin);
  const current = await currentPlayers(admin);

  const read = readImport(String(csv), fields, current, sameAs);
  const { players, warnings } = read;
  const errors = read.errors.length ? read.errors : importClashes(players, current);
  const changed = importChanges(players, current, fields);
  return {
    errors,
    warnings,
    added: players.filter((p) => p.isNew).map(displayName),
    changed,
    unchanged: players.filter((p) => !p.isNew).length - changed.length,
    duplicates: players
      .filter((p) => p.possibleMatches.length)
      .map((p) => ({ line: p.line, name: displayName(p), matches: p.possibleMatches })),
  };
}

/**
 * Applies a CSV import. Re-reads the file on the server so the preview can't be
 * tampered with. `sameAs`: line → existing slug ("same person") or "" ("new").
 * People without contact info are imported anyway (the organization's contact rule applies when one is edited).
 */
export async function importPlayers(
  orgId: string,
  csv: string,
  sameAs: Record<number, string> = {},
  /** Changes the admin unticked: player slug → change keys to leave as they are */
  rejected: Record<string, string[]> = {},
): Promise<{ error?: string; added?: number; updated?: number }> {
  const admin = await requireOrgStaff(orgId);
  const { org, supabase } = admin;
  const current = await currentPlayers(admin);
  const read = readImport(String(csv), await orgFields(admin), current, sameAs);
  const players = dropRejected(read.players, rejected);
  const errors = read.errors.length ? read.errors : importClashes(players, current);
  if (errors.length) return { error: errors[0] };
  if (players.some((p) => p.possibleMatches.length)) return { error: "Answer the possible duplicates first." };
  if (!players.length) return { added: 0, updated: 0 };

  const { data: existing } = await supabase
    .from("players")
    .select("id, slug, first_name, last_name, player_field_values(values)")
    .eq("org_id", org.id)
    .returns<(Player & { player_field_values: { values: FieldValues } | null })[]>();
  const bySlug = new Map((existing ?? []).map((p) => [p.slug, p]));

  // Matched on (org_id, slug); every row has the same keys so bulk upsert never fills a missing column with null.
  const rows = players.map((p) => {
    const cur = bySlug.get(p.slug);
    return {
      org_id: org.id,
      slug: p.slug,
      first_name: p.first_name ?? cur?.first_name ?? "",
      last_name: p.last_name ?? cur?.last_name ?? "",
    };
  });
  if (rows.some((r) => !r.first_name.trim())) return { error: "Every player needs a first name." };
  const { data: saved, error } = await supabase
    .from("players")
    .upsert(rows, { onConflict: "org_id,slug" })
    .select("id, slug")
    .returns<Pick<Player, "id" | "slug">[]>();
  if (error || !saved) return { error: "The import failed; nothing was changed." };
  const savedIds = new Map(saved.map((p) => [p.slug, p.id]));
  const valueRows = players.map((p) => ({
    player_id: savedIds.get(p.slug)!,
    values: { ...fieldValuesOf(bySlug.get(p.slug) ?? {}), ...p.field_values },
  }));
  if (!(await saveFieldValues(admin, valueRows))) return { error: "The players were saved, but not their custom fields." };

  // Contacts: only where the file has an email or phone
  const ids = new Map(saved.map((p) => [p.slug, p.id]));
  const withContact = players.filter((p) => p.email || p.phone);
  if (withContact.length) {
    const { data: currentContacts } = await supabase
      .from("player_contacts")
      .select("player_id, email, phone")
      .in(
        "player_id",
        withContact.map((p) => ids.get(p.slug)!),
      )
      .returns<{ player_id: string; email: string | null; phone: string | null }[]>();
    const contactById = new Map((currentContacts ?? []).map((c) => [c.player_id, c]));
    const contactRows = withContact.map((p) => {
      const id = ids.get(p.slug)!;
      const cur = contactById.get(id);
      return { player_id: id, email: p.email ?? cur?.email ?? null, phone: p.phone ?? cur?.phone ?? null };
    });
    const { error: contactError } = await supabase.from("player_contacts").upsert(contactRows);
    if (contactError) {
      return {
        error:
          contactError.code === "23505"
            ? "Players were imported, but an email in the file belongs to someone else, so contact info wasn't saved."
            : "Players were imported, but contact info failed to save. Try the import again.",
      };
    }
  }

  const added = players.filter((p) => p.isNew);
  const updated = players.filter((p) => !p.isNew);
  const named = (p: ImportedPlayer) =>
    fullName(p.first_name ?? bySlug.get(p.slug)?.first_name ?? "", p.last_name ?? bySlug.get(p.slug)?.last_name ?? "");
  await logOrgAction(org.id, admin.user, "players_imported", {
    detail: {
      added: added.length,
      updated: updated.length,
      names: added.map(named).slice(0, 50),
      updatedNames: updated.map(named).slice(0, 50),
    },
  });
  refresh();
  return { added: added.length, updated: updated.length };
}

/** Photo files live at <org id>/<player id>-<8 hex>.jpg */
const photoPathFor = (orgId: string, playerId: string) => new RegExp(`^${orgId}/${playerId}-[0-9a-f]{8}\\.jpg$`);

/** One-time URLs the browser uploads a (resized) photo to: the circle and the original it was cut from. */
export async function createPhotoUpload(
  orgId: string,
  playerId: string,
): Promise<{ path: string; token: string; sourceToken: string } | { error: string }> {
  const { org, supabase } = await requireOrgStaff(orgId);
  if (!(await playerInOrg(supabase, org.id, playerId))) return { error: "Player not found." };

  const path = `${org.id}/${playerId}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  const storage = createAdminClient().storage.from(PHOTO_BUCKET);
  const [{ data, error }, { data: src, error: srcError }] = await Promise.all([
    storage.createSignedUploadUrl(path),
    storage.createSignedUploadUrl(sourcePath(path)),
  ]);
  if (error || !data || srcError || !src) return { error: "Couldn't start the upload." };
  return { path, token: data.token, sourceToken: src.token };
}

/**
 * Points the player at an uploaded photo (or removes it with null), deleting the old
 * files. `crop` is the square cut from the original; `keepSource` re-uses the previous
 * original (re-cropping) instead of a newly uploaded one.
 */
export async function setPlayerPhoto(
  orgId: string,
  playerId: string,
  path: string | null,
  crop: { x: number; y: number; size: number } | null = null,
  keepSource = false,
): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (!isUuid(playerId)) return { error: "Player not found." };
  if (path !== null && !photoPathFor(org.id, playerId).test(path)) return { error: "Invalid photo." };

  const { data: player } = await supabase
    .from("players")
    .select("photo_path, first_name, last_name")
    .eq("id", playerId)
    .eq("org_id", org.id)
    .maybeSingle<Player>();
  if (!player) return { error: "Player not found." };
  const storage = createAdminClient().storage.from(PHOTO_BUCKET);
  if (path && keepSource && player.photo_path) {
    const { error: copyError } = await storage.copy(sourcePath(player.photo_path), sourcePath(path));
    if (copyError) crop = null; // no original to keep: the new photo becomes the original
  }
  const cleanCrop = crop && [crop.x, crop.y, crop.size].every((n) => Number.isFinite(n)) ? { x: crop.x, y: crop.y, size: crop.size } : null;
  const { error } = await supabase
    .from("players")
    .update({ photo_path: path, photo_crop: path ? cleanCrop : null })
    .eq("id", playerId)
    .eq("org_id", org.id);
  if (error) return { error: "Couldn't save the photo." };
  if (player.photo_path && player.photo_path !== path) {
    await storage.remove([player.photo_path, sourcePath(player.photo_path)]);
  }
  await logOrgAction(org.id, user, "player_photo", {
    detail: { name: fullName(player.first_name, player.last_name), player_id: playerId, removed: !path },
  });
  refresh();
  return {};
}

/** Full edit form on a player's page (includes changing their slug). Form fields: first_name, last_name, slug, email, phone, field:<id>. */
export async function updatePlayer(orgId: string, playerId: string, _: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireOrgStaff(orgId);
  const { org, supabase } = admin;
  if (!isUuid(playerId)) return { error: "Player not found." };

  const first = cleanLast(String(formData.get("first_name") ?? ""));
  const last = cleanLast(String(formData.get("last_name") ?? ""));
  if (!first) return { error: "First name is required." };
  if (tooLong(first, last)) return { error: "That name is too long." };
  const newSlug = slugify(String(formData.get("slug") ?? ""));
  if (!newSlug) return { error: "The address can only use letters, numbers and dashes." };

  const fields = await orgFields(admin);
  const fv = cleanFieldValues(fields, Object.fromEntries(fields.map((f) => [f.id, formData.get(`field:${f.id}`)])));
  if ("error" in fv) return { error: fv.error };
  const em = cleanEmail(String(formData.get("email") ?? ""));
  if ("error" in em) return { error: em.error };
  const ph = cleanPhone(String(formData.get("phone") ?? ""));
  if ("error" in ph) return { error: ph.error };
  const ruleError = contactRuleError(org.contact_rule, { email: em.email, phone: ph.phone });
  if (ruleError) return { error: ruleError };
  const taken = await contactTaken(admin, playerId, em.email, ph.phone);
  if (taken) return { error: taken };
  const before = await playerState(admin, playerId, fields);
  if (!before) return { error: "That player isn't in this organization." };

  const { error } = await supabase
    .from("players")
    .update({ first_name: first, last_name: last, slug: newSlug })
    .eq("id", playerId)
    .eq("org_id", org.id);
  if (error) return { error: error.code === "23505" ? `Another player already uses the address "${newSlug}".` : "Couldn't save." };

  if (!(await saveFieldValues(admin, [{ player_id: playerId, values: fv.values }])))
    return { error: "Saved, but couldn't save the custom fields." };
  const { error: contactError } = await supabase.from("player_contacts").upsert({ player_id: playerId, email: em.email, phone: ph.phone });
  if (contactError) {
    return {
      error:
        contactError.code === "23505"
          ? `Saved, but not the contact info: someone else has that email.`
          : "Saved, but couldn't save the contact info.",
    };
  }

  const changes = diffSettings(before, stateOf(first, last, em.email, ph.phone, fv.values, fields, newSlug));
  if (changes.length) {
    await logOrgAction(org.id, admin.user, "player_edited", { detail: { name: fullName(first, last), player_id: playerId, changes } });
  }
  redirect(`/${org.slug}/admin/players/${playerId}`);
}

/**
 * Merges the duplicate (by slug) into the kept player: rosters, captain spots and contact info move over, blank info is
 * filled in, and the duplicate is deleted.
 */
export async function mergePlayers(orgId: string, keepId: string, dupeSlug: string): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (!isUuid(keepId) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(dupeSlug))) return { error: "Invalid player." };
  const [{ data: keep }, { data: dupe }] = await Promise.all([
    supabase.from("players").select("id, first_name, last_name").eq("org_id", org.id).eq("id", keepId).maybeSingle<Player>(),
    supabase.from("players").select("id, first_name, last_name").eq("org_id", org.id).eq("slug", dupeSlug).maybeSingle<Player>(),
  ]);
  if (!keep || !dupe || keep.id === dupe.id) return { error: "Pick another player from this organization." };

  const db = createAdminClient();
  const { data: orphanPhoto, error } = await db.rpc("merge_players", { p_keep: keep.id, p_dupe: dupe.id });
  if (error) return { error: error.code === "P0001" ? error.message : "The merge failed; nothing was changed." };
  if (orphanPhoto) await db.storage.from(PHOTO_BUCKET).remove([orphanPhoto as string, sourcePath(orphanPhoto as string)]);
  await logOrgAction(org.id, user, "players_merged", {
    detail: { name: fullName(keep.first_name, keep.last_name), merged: fullName(dupe.first_name, dupe.last_name), player_id: keep.id },
  });
  refresh();
  return {};
}

/** "Not the same person": Merge & fix stops suggesting this pair. */
export async function dismissDuplicate(orgId: string, idA: string, idB: string): Promise<{ error?: string }> {
  const { org, supabase } = await requireOrgStaff(orgId);
  if (!isUuid(idA) || !isUuid(idB) || idA === idB) return { error: "Player not found." };
  const { data: pair } = await supabase.from("players").select("id").eq("org_id", org.id).in("id", [idA, idB]);
  if (pair?.length !== 2) return { error: "Player not found." };
  const [a, b] = [idA.toLowerCase(), idB.toLowerCase()].sort();
  const { error } = await supabase
    .from("player_merge_dismissals")
    .upsert({ org_id: org.id, player_a: a, player_b: b }, { ignoreDuplicates: true });
  return error ? { error: "Couldn't save that." } : {};
}

/**
 * Marks players active or inactive. Players on a team in a season that isn't archived stay active; those are left
 * alone and returned in `blocked`.
 */
export async function setPlayersActive(
  orgId: string,
  ids: string[],
  active: boolean,
): Promise<{ error?: string; changed?: string[]; blocked?: { name: string; season: string }[] }> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (!Array.isArray(ids) || ids.length > 1000 || !ids.every(isUuid)) return { error: "Invalid player." };
  if (!ids.length) return { changed: [] };

  let blocked: { id: string; name: string; season: string }[] = [];
  if (!active) {
    const { data: onTeams } = await supabase
      .from("team_players")
      .select("player_id, players!inner(org_id, first_name, last_name), seasons!inner(name, archived_at)")
      .in("player_id", ids)
      .eq("players.org_id", org.id)
      .is("seasons.archived_at", null)
      .returns<{ player_id: string; players: { first_name: string; last_name: string }; seasons: { name: string } }[]>();
    const busy = new Map<string, { id: string; name: string; season: string }>();
    for (const r of onTeams ?? [])
      busy.set(r.player_id, {
        id: r.player_id,
        name: fullName(r.players.first_name, r.players.last_name) || "A player",
        season: r.seasons.name,
      });
    blocked = [...busy.values()];
  }
  const blockedIds = new Set(blocked.map((b) => b.id));
  const changed = ids.filter((id) => !blockedIds.has(id));
  if (changed.length) {
    const { data: done, error } = await supabase
      .from("players")
      .update({ active })
      .eq("org_id", org.id)
      .in("id", changed)
      .select("id, first_name, last_name")
      .returns<{ id: string; first_name: string; last_name: string }[]>();
    if (error) return { error: "Couldn't update them." };
    await logOrgAction(org.id, user, "players_active", {
      detail: { active, count: done?.length ?? 0, names: (done ?? []).map((p) => fullName(p.first_name, p.last_name)).slice(0, 50) },
    });
    refresh();
    return { changed: (done ?? []).map((p) => p.id), blocked: blocked.map(({ name, season }) => ({ name, season })) };
  }
  return { changed: [], blocked: blocked.map(({ name, season }) => ({ name, season })) };
}
