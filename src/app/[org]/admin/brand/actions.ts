"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { logAdminAction, logOrgAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin, requireOrgAdmin } from "@/lib/auth";
import { PHOTO_BUCKET } from "@/lib/photos";
import type { SponsorTile } from "@/lib/sponsor-tile";
import { SPONSORS_MODES, type SponsorRow, type SponsorsMode } from "@/lib/sponsors";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { cleanUrl } from "@/lib/url";
import type { BrandLevel } from "./level";

// Logos and sponsors of an organization, a league or a season. Every action takes the level and that row's id and
// checks admin access to it first; writes go through the session client, so row-level security checks again. The
// secret key only signs uploads and deletes files nothing uses.

type Result = { error?: string };

const TABLE = { org: "organizations", league: "leagues", season: "seasons" } as const;

/** Seasons long over are archived first, so they keep the logo and sponsors they had. */
async function archiveEnded(supabase: SupabaseClient, by: { org_id: string } | { id: string }): Promise<Result> {
  const { data, error } = await supabase.from("leagues").select("id").match(by).returns<{ id: string }[]>();
  const done = error ? [] : await Promise.all(data.map((l) => supabase.rpc("auto_archive_seasons", { p_league: l.id })));
  return error || done.some((r) => r.error) ? { error: "Couldn't save. Try again." } : {};
}

/** The row being edited, once the signed-in user is confirmed as its admin. Archived seasons are read-only. */
async function scope(level: BrandLevel, id: string) {
  if (!isUuid(id)) notFound();
  if (level === "org") {
    const { org, supabase, user } = await requireOrgAdmin(id);
    const log = (kind: string) => logOrgAction(org.id, user, kind);
    const kept = await archiveEnded(supabase, { org_id: org.id });
    if (kept.error) return { error: kept.error };
    return { id: org.id, orgId: org.id, leagueId: null, seasonId: null, supabase, log };
  }
  if (level !== "league" && level !== "season") notFound();
  let leagueId = id;
  if (level === "season") {
    // Read through row-level security (a stranger sees nothing), then the usual admin check on its league
    const { data } = await (await createClient()).from("seasons").select("*").eq("id", id).maybeSingle<{
      league_id: string;
      archived_at: string | null;
    }>();
    if (!data) notFound();
    await requireLeagueAdmin(data.league_id);
    if (data.archived_at) return { error: "Archived seasons are read-only. Unarchive it to make changes." };
    leagueId = data.league_id;
  }
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  if (level === "league") {
    const kept = await archiveEnded(supabase, { id: league.id });
    if (kept.error) return { error: kept.error };
  }
  const log = (kind: string) => logAdminAction(league, user, kind, level === "season" ? { detail: { season: id } } : {});
  return { id, orgId: org.id, leagueId: league.id, seasonId: level === "season" ? id : null, supabase, log };
}

/** A one-time URL the browser uploads a (resized) PNG to. */
export async function createImageUpload(
  level: BrandLevel,
  id: string,
  kind: "logo" | "sponsor",
): Promise<{ path: string; token: string } | { error: string }> {
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error! };
  if (kind !== "logo" && kind !== "sponsor") return { error: "Couldn't start the upload." };
  const path = `${s.orgId}/${kind}-${crypto.randomUUID().slice(0, 8)}.png`;
  const { data, error } = await createAdminClient().storage.from(PHOTO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "Couldn't start the upload." };
  return { path, token: data.token };
}

const isImagePath = (orgId: string, kind: "logo" | "sponsor", path: unknown): path is string =>
  typeof path === "string" && new RegExp(`^${orgId}/${kind}-[0-9a-f]{8}\\.png$`).test(path);

/** Deletes an image of this organization once nothing anywhere points at it. */
async function removeIfUnused(orgId: string, path: string | null | undefined) {
  if (!path?.startsWith(`${orgId}/`)) return;
  const db = createAdminClient();
  const uses = await Promise.all(
    ["organizations", "leagues", "seasons", "sponsors"].map((table) =>
      db.from(table).select("id", { count: "exact", head: true }).eq("logo_path", path),
    ),
  );
  // An unknown count keeps the file
  if (uses.every((u) => u.count === 0)) await db.storage.from(PHOTO_BUCKET).remove([path]);
}

/** Sets this level's logo, or with null goes back to the level above's (none, for the organization). */
export async function setLogo(level: BrandLevel, id: string, path: string | null): Promise<Result> {
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error };
  if (path !== null && !isImagePath(s.orgId, "logo", path)) return { error: "Invalid logo." };
  const { data: before } = await s.supabase.from(TABLE[level]).select("*").eq("id", s.id).maybeSingle<{ logo_path?: string | null }>();
  const { error } = await s.supabase.from(TABLE[level]).update({ logo_path: path }).eq("id", s.id);
  if (error) return { error: "Couldn't save the logo." };
  if (before?.logo_path !== path) await removeIfUnused(s.orgId, before?.logo_path);
  await s.log("logo_changed");
  refresh();
  return {};
}

type Scope = Extract<Awaited<ReturnType<typeof scope>>, { orgId: string }>;

/** One sponsor of the list being edited, or null. */
async function findSponsor(s: Scope, sponsorId: string) {
  if (!isUuid(sponsorId)) return null;
  const { data } = await s.supabase.from("sponsors").select("*").eq("id", sponsorId).eq("org_id", s.orgId).maybeSingle<SponsorRow>();
  return data && data.league_id === s.leagueId && data.season_id === s.seasonId ? data : null;
}

function cleanFields(input: { name: string; link: string; tile: SponsorTile }) {
  const name = String(input?.name ?? "")
    .trim()
    .slice(0, 100);
  if (!name) return { error: "Give the sponsor a name." } as const;
  const link = cleanUrl(input.link);
  if ("error" in link) return { error: link.error } as const;
  if (input.tile !== "light" && input.tile !== "dark") return { error: "Pick a background." } as const;
  return { name, link_url: link.url, tile: input.tile } as const;
}

export async function addSponsor(
  level: BrandLevel,
  id: string,
  input: { name: string; link: string; tile: SponsorTile; path: string },
): Promise<Result & { sponsor?: SponsorRow }> {
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error };
  const fields = cleanFields(input);
  if ("error" in fields) return { error: fields.error };
  if (!isImagePath(s.orgId, "sponsor", input.path)) return { error: "Invalid logo." };
  const q = s.supabase.from("sponsors").select("sort_order").eq("org_id", s.orgId);
  const byLeague = s.leagueId ? q.eq("league_id", s.leagueId) : q.is("league_id", null);
  const { data: last } = await (s.seasonId ? byLeague.eq("season_id", s.seasonId) : byLeague.is("season_id", null))
    .order("sort_order", { ascending: false })
    .limit(1)
    .returns<{ sort_order: number }[]>();
  const { data, error } = await s.supabase
    .from("sponsors")
    .insert({
      org_id: s.orgId,
      league_id: s.leagueId,
      season_id: s.seasonId,
      logo_path: input.path,
      sort_order: (last?.[0]?.sort_order ?? 0) + 1,
      ...fields,
    })
    .select("*")
    .single<SponsorRow>();
  if (error || !data) return { error: "Couldn't add the sponsor." };
  await s.log("sponsor_changed");
  refresh();
  return { sponsor: data };
}

export async function updateSponsor(
  level: BrandLevel,
  id: string,
  sponsorId: string,
  input: { name: string; link: string; tile: SponsorTile },
): Promise<Result> {
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error };
  const fields = cleanFields(input);
  if ("error" in fields) return { error: fields.error };
  if (!(await findSponsor(s, sponsorId))) return { error: "Sponsor not found." };
  const { error } = await s.supabase.from("sponsors").update(fields).eq("id", sponsorId);
  if (error) return { error: "Couldn't save." };
  await s.log("sponsor_changed");
  refresh();
  return {};
}

/** Saves the list's order (ids, first to last). */
export async function reorderSponsors(level: BrandLevel, id: string, ids: string[]): Promise<Result> {
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error };
  if (!Array.isArray(ids) || ids.length > 200 || !ids.every(isUuid)) return { error: "Couldn't save the order." };
  const { error } = await s.supabase.rpc("reorder_sponsors", { p_ids: ids, p_org: s.orgId, p_league: s.leagueId, p_season: s.seasonId });
  if (error) return { error: "Couldn't save the order." };
  await s.log("sponsor_changed");
  refresh();
  return {};
}

export async function deleteSponsor(level: BrandLevel, id: string, sponsorId: string): Promise<Result> {
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error };
  const row = await findSponsor(s, sponsorId);
  if (!row) return { error: "Sponsor not found." };
  const { error } = await s.supabase.from("sponsors").delete().eq("id", row.id);
  if (error) return { error: "Couldn't remove it." };
  // Frozen seasons' lists are copies sharing logo files
  await removeIfUnused(s.orgId, row.logo_path);
  await s.log("sponsor_changed");
  refresh();
  return {};
}

/** How a league's or season's sponsors combine with the level above's. "Add" and "Replace" share its own list. */
export async function setSponsorsMode(level: "league" | "season", id: string, mode: SponsorsMode): Promise<Result> {
  if (level !== "league" && level !== "season") notFound();
  if (!(SPONSORS_MODES[level] as readonly string[]).includes(mode)) return { error: "Pick one of the options." };
  const s = await scope(level, id);
  if ("error" in s) return { error: s.error };
  const { error } = await s.supabase.from(TABLE[level]).update({ sponsors_mode: mode }).eq("id", s.id);
  if (error) return { error: "Couldn't save that." };
  await s.log("sponsor_changed");
  refresh();
  return {};
}
