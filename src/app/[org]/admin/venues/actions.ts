"use server";

import { refresh } from "next/cache";
import { logOrgAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireOrgAdmin } from "@/lib/auth";

// The organization keeps the venue list. Org admins only (requireOrgAdmin); row-level security checks it again.
type Result = { error?: string; id?: string };

export interface VenueInput {
  id?: string;
  name: string;
  nickname?: string | null;
  address?: string | null;
  notes?: string | null;
  courts: { id?: string; name: string }[];
}

const short = (v: unknown, max: number) => (typeof v === "string" && v.trim().length <= max ? v.trim() : null);

/** Adds a venue (no id) or changes one, with its courts in order. A court a season uses can't be removed. */
export async function saveVenue(orgId: string, input: VenueInput): Promise<Result> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  const name = short(input?.name, 100);
  const address = input?.address == null ? "" : short(input.address, 300);
  const notes = input?.notes == null ? "" : short(input.notes, 1000);
  if (!name) return { error: "Give the venue a name (100 characters at most)." };
  const nickname = input?.nickname == null ? "" : short(input.nickname, 20);
  if (nickname === null) return { error: "Keep the nickname to 20 characters, like RP." };
  if (address === null) return { error: "That address is too long." };
  if (notes === null) return { error: "Those notes are too long." };
  if (input.id !== undefined && !isUuid(input.id)) return { error: "Couldn't save that." };
  const courts = Array.isArray(input.courts) ? input.courts : null;
  if (!courts || courts.length > 50) return { error: "A venue can have up to 50 places to play." };
  const cleanCourts: { id?: string; name: string }[] = [];
  for (const c of courts) {
    const n = short(c?.name, 60);
    if (!n || (c.id !== undefined && !isUuid(c.id))) return { error: "Every place to play needs a name (60 characters at most)." };
    cleanCourts.push(c.id ? { id: c.id, name: n } : { name: n });
  }
  const { data, error } = await supabase.rpc("save_venue", {
    p_org: org.id,
    p_id: input.id ?? null,
    p_name: name,
    p_address: address,
    p_notes: notes,
    p_courts: cleanCourts,
  });
  if (error) {
    if (error.code === "22023") return { error: error.message };
    return { error: error.code === "23505" ? "Two places to play have the same name." : "Couldn't save the venue." };
  }
  // shortcut: a second write after save_venue, not one transaction; a failure here keeps the old nickname and says so
  const { error: nickError } = await supabase
    .from("venues")
    .update({ nickname: nickname || null })
    .eq("id", data)
    .eq("org_id", org.id);
  if (nickError) return { error: "Saved the venue, but not its nickname. Try again." };
  refresh();
  await logOrgAction(org.id, user, "venue_saved", { detail: { venue: name, courts: cleanCourts.length } });
  return { id: data as string };
}

/** The eye: a hidden venue stays where it's used, but new leagues and seasons aren't offered it. */
export async function setVenueHidden(orgId: string, venueId: string, hidden: boolean): Promise<Result> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!isUuid(venueId) || typeof hidden !== "boolean") return { error: "Couldn't save that." };
  const { data, error } = await supabase
    .from("venues")
    .update({ hidden })
    .eq("id", venueId)
    .eq("org_id", org.id)
    .select("name")
    .maybeSingle<{ name: string }>();
  if (error?.code === "PGRST204") return { error: "Almost ready: try again in a minute." };
  if (error || !data) return { error: "Couldn't save that." };
  refresh();
  await logOrgAction(org.id, user, "venue_hidden", { detail: { venue: data.name, hidden } });
  return {};
}

/** Deletes a venue (and its courts). Refused while a season uses it. */
export async function deleteVenue(orgId: string, venueId: string): Promise<Result> {
  const { org, supabase, user } = await requireOrgAdmin(orgId);
  if (!isUuid(venueId)) return { error: "Couldn't delete that." };
  const { data: venue } = await supabase
    .from("venues")
    .select("name")
    .eq("id", venueId)
    .eq("org_id", org.id)
    .maybeSingle<{ name: string }>();
  if (!venue) return { error: "That venue is already gone." };
  const { error } = await supabase.from("venues").delete().eq("id", venueId).eq("org_id", org.id);
  if (error) {
    return { error: error.code === "23503" ? "A season uses this venue. Take it out of that season first." : "Couldn't delete the venue." };
  }
  refresh();
  await logOrgAction(org.id, user, "venue_deleted", { detail: { venue: venue.name } });
  return {};
}

/** Puts the venues in the given order (ids of this organization's venues, all of them). */
export async function reorderVenues(orgId: string, venueIds: string[]): Promise<Result> {
  const { org, supabase } = await requireOrgAdmin(orgId);
  if (!Array.isArray(venueIds) || !venueIds.every(isUuid) || new Set(venueIds).size !== venueIds.length)
    return { error: "Couldn't save that." };
  const { data } = await supabase.from("venues").select("id").eq("org_id", org.id).returns<{ id: string }[]>();
  if (!data || data.length !== venueIds.length || !data.every((v) => venueIds.includes(v.id)))
    return { error: "The venue list changed. Reload and try again." };
  for (const [i, id] of venueIds.entries()) {
    const { error } = await supabase.from("venues").update({ sort_order: i }).eq("id", id).eq("org_id", org.id);
    if (error) return { error: "Couldn't save the order." };
  }
  refresh();
  return {};
}
