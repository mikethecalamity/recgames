"use server";

import { venueLabel } from "@/lib/venue-label";
import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { isUuid } from "@/lib/accounts";
import { logAdminAction } from "@/lib/activity";
import { requireLeagueAdmin } from "@/lib/auth";
import { copyMessage, type CopyReport } from "@/lib/games/refs";
import { samePersonCheck, type Candidate } from "@/lib/player-match";
import { allPlayers, createPlayer, playerInOrg, readContact, text } from "@/lib/roster";
import type { FormState } from "@/lib/types";

// The league's and a season's Referees pages. Each action checks requireLeagueAdmin and that the season is the
// league's; the database functions check that again, and every other id.

type Result = { error?: string };
type Admin = Awaited<ReturnType<typeof requireLeagueAdmin>>;
type DbError = { code?: string; message: string };

const BAD = "That isn't part of this season. Reload the page.";
const failed = (e: DbError) => ({ error: e.code === "22023" || e.code === "55000" ? e.message : "Couldn't save that. Try again." });

async function leagueEvent({ league, supabase }: Admin, eventId: string): Promise<string> {
  if (!isUuid(eventId)) notFound();
  const { data, error } = await supabase.from("events").select("id").eq("id", eventId).eq("league_id", league.id).maybeSingle();
  if (error) throw new Error(`Couldn't load the season: ${error.message}`);
  if (!data) notFound();
  return eventId;
}

async function done({ league, user }: Admin, detail: Record<string, unknown>): Promise<Result> {
  await logAdminAction(league, user, "refs_changed", { detail });
  refresh();
  return {};
}

/** Makes an organization player (picked, or added new) one of the league's refs, and of a season's with `eventId`. */
export async function addRef(
  leagueId: string,
  eventId: string | null,
  _: FormState,
  fd: FormData,
): Promise<FormState | { name: string; candidates: Candidate[] }> {
  const admin = await requireLeagueAdmin(leagueId);
  const { league, org, supabase } = admin;
  if (eventId !== null) await leagueEvent(admin, eventId);

  let playerId = text(fd, "player_id");
  let created = false;
  if (playerId) {
    if (!(await playerInOrg(supabase, org.id, playerId))) return { error: "That player isn't in this organization." };
  } else {
    const parsed = readContact(fd, "phone");
    if ("error" in parsed) return parsed;
    const ask = samePersonCheck(parsed.contact, await allPlayers(supabase, org.id), text(fd, "new_person"));
    if (ask) return ask;
    const made = await createPlayer(supabase, org.id, parsed.contact);
    if ("error" in made) return made;
    playerId = made.id;
    created = true;
  }
  const { error } = await supabase.rpc("add_ref", { p_league: league.id, p_player: playerId, p_event: eventId });
  if (error) {
    // Don't leave the player we just made behind: a retry would make them twice
    if (created) await supabase.from("players").delete().eq("id", playerId);
    return failed(error);
  }
  await done(admin, { added: playerId });
  return { message: "Added." };
}

export async function setRefActive(leagueId: string, officialId: string, active: boolean): Promise<Result> {
  const admin = await requireLeagueAdmin(leagueId);
  if (!isUuid(officialId) || typeof active !== "boolean") return { error: BAD };
  const { error } = await admin.supabase.rpc("set_ref_active", { p_league: admin.league.id, p_official: officialId, p_active: active });
  return error ? failed(error) : done(admin, { official_id: officialId, active });
}

/** Off the league's refs and its seasons'; played games keep them, and they stay one of the organization's players. */
export async function removeRef(leagueId: string, officialId: string): Promise<Result> {
  const admin = await requireLeagueAdmin(leagueId);
  if (!isUuid(officialId)) return { error: BAD };
  const { error } = await admin.supabase.rpc("remove_ref", { p_league: admin.league.id, p_official: officialId });
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  return error ? failed(error) : done(admin, { official_id: officialId, removed: true });
}

export async function addSeasonRef(leagueId: string, eventId: string, officialId: string): Promise<Result> {
  const admin = await requireLeagueAdmin(leagueId);
  await leagueEvent(admin, eventId);
  if (!isUuid(officialId)) return { error: BAD };
  const { error } = await admin.supabase.rpc("add_season_ref", { p_event: eventId, p_official: officialId });
  return error ? failed(error) : done(admin, { official_id: officialId });
}

export async function removeSeasonRef(leagueId: string, eventId: string, officialId: string): Promise<Result> {
  const admin = await requireLeagueAdmin(leagueId);
  await leagueEvent(admin, eventId);
  if (!isUuid(officialId)) return { error: BAD };
  const { error } = await admin.supabase.rpc("remove_season_ref", { p_event: eventId, p_official: officialId });
  return error ? failed(error) : done(admin, { official_id: officialId, removed: true });
}

export interface RefTarget {
  dayId?: string;
  courtId?: string;
  matchId?: string;
}

/** `choice`: a season ref's id, "none" (no ref), or "usual" (take the swap away). */
export async function setRef(leagueId: string, eventId: string, target: RefTarget, choice: string): Promise<Result> {
  const admin = await requireLeagueAdmin(leagueId);
  await leagueEvent(admin, eventId);
  const { dayId, courtId, matchId } = target ?? {};
  if (![dayId, courtId, matchId].every((id) => id === undefined || isUuid(id))) return { error: BAD };
  if (!dayId && !courtId && !matchId) return { error: BAD }; // a ref for every game: no page shows one
  if (choice !== "none" && choice !== "usual" && !isUuid(choice)) return { error: BAD };
  const { error } = await admin.supabase.rpc("set_ref", {
    p_event: eventId,
    p_official: isUuid(choice) ? choice : null,
    p_day: dayId ?? null,
    p_court: courtId ?? null,
    p_match: matchId ?? null,
    p_usual: choice === "usual",
  });
  return error ? failed(error) : done(admin, { ...target, choice });
}

export async function copyRefs(leagueId: string, eventId: string, fromEventId: string): Promise<Result & { message?: string }> {
  const admin = await requireLeagueAdmin(leagueId);
  await leagueEvent(admin, eventId);
  await leagueEvent(admin, fromEventId);
  const { data, error } = await admin.supabase.rpc("copy_refs", { p_event: eventId, p_from: fromEventId });
  if (error) return failed(error);
  const report = data as CopyReport;
  const { data: courts } = await admin.supabase
    .from("courts")
    .select("id, name, venues(name, nickname)")
    .in("id", [...report.copied, ...report.unused, ...report.chosen])
    .returns<{ id: string; name: string; venues: { name: string; nickname: string | null } | null }[]>();
  const names = new Map((courts ?? []).map((c) => [c.id, venueLabel(c.venues, c.name)]));
  await done(admin, { copied_from: fromEventId });
  return { message: copyMessage(report, (id) => names.get(id) ?? "a venue") };
}
