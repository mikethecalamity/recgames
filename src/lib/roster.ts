import "server-only";
import { cleanEmail, isUuid } from "./accounts";
import { normalizePhone } from "./games/team-import";
import { uniquePlayerSlug } from "./player-match";
import type { createClient } from "./supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

export const text = (fd: FormData, k: string) =>
  String(fd.get(k) ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** A yyyy-mm-dd date, "" for none, or null if it isn't a real date. */
export function cleanDate(v: string): string | null | "" {
  if (!v) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return Number.isNaN(Date.parse(v + "T00:00:00Z")) ? null : v;
}

export interface Contact {
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
}

/** A player's name, email and phone from a form, checked. */
export function readContact(fd: FormData): { contact: Contact } | { error: string } {
  const first_name = text(fd, "first_name");
  const last_name = text(fd, "last_name");
  if (!first_name) return { error: "Enter the player's first name." };
  if (first_name.length > 80 || last_name.length > 80) return { error: "That name is too long." };
  const rawEmail = text(fd, "email");
  const email = rawEmail ? cleanEmail(rawEmail) : null;
  if (rawEmail && !email) return { error: "That email doesn't look right." };
  const rawPhone = text(fd, "phone");
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  if (rawPhone && !phone) return { error: "Phones need 10 digits." };
  return { contact: { first_name, last_name, email, phone } };
}

/** The player who already has this email in the league (other than `exceptId`), if any. */
export async function emailOwner(db: Db, leagueId: string, email: string, exceptId?: string): Promise<string | null> {
  const { data } = await db.from("player_contacts").select("player_id").eq("league_id", leagueId).eq("email", email).limit(2);
  return data?.find((r) => r.player_id !== exceptId)?.player_id ?? null;
}

/** Creates a player (and contact) in the league. Returns the id, or an error message. */
export async function createPlayer(db: Db, leagueId: string, c: Contact): Promise<{ id: string } | { error: string }> {
  if (c.email && (await emailOwner(db, leagueId, c.email))) return { error: `Someone in this league already has the email ${c.email}.` };
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: taken } = await db
      .from("players")
      .select("slug")
      .eq("league_id", leagueId)
      .ilike("slug", `${uniquePlayerSlug(c.first_name, c.last_name, new Set())}%`);
    const slug = uniquePlayerSlug(c.first_name, c.last_name, new Set((taken ?? []).map((r) => String(r.slug))));
    const { data, error } = await db
      .from("players")
      .insert({ league_id: leagueId, slug, first_name: c.first_name, last_name: c.last_name })
      .select("id")
      .single();
    if (error?.code === "23505") continue; // slug taken a moment ago: pick again
    if (error || !data) return { error: "Couldn't add the player." };
    if (c.email || c.phone) {
      const { error: ce } = await db.from("player_contacts").insert({ player_id: data.id, email: c.email, phone: c.phone });
      if (ce) {
        await db.from("players").delete().eq("id", data.id);
        return {
          error: ce.code === "23505" ? `Someone in this league already has the email ${c.email}.` : "Couldn't save their contact info.",
        };
      }
    }
    return { id: data.id };
  }
  return { error: "Couldn't pick an address for that player. Try again." };
}

/** Season of a team, if the team belongs to this league. */
export async function teamInLeague(db: Db, leagueId: string, teamId: string) {
  if (!isUuid(teamId)) return null;
  const { data } = await db
    .from("teams")
    .select("id, name, season_id, seasons!inner(league_id)")
    .eq("id", teamId)
    .eq("seasons.league_id", leagueId)
    .maybeSingle();
  return data ? { id: data.id as string, name: data.name as string, season_id: data.season_id as string } : null;
}

export async function seasonInLeague(db: Db, leagueId: string, seasonId: string) {
  if (!isUuid(seasonId)) return null;
  const { data } = await db.from("seasons").select("id, slug, name").eq("id", seasonId).eq("league_id", leagueId).maybeSingle();
  return data as { id: string; slug: string; name: string } | null;
}

export async function playerInLeague(db: Db, leagueId: string, playerId: string) {
  if (!isUuid(playerId)) return null;
  const { data } = await db.from("players").select("id, first_name, last_name").eq("id", playerId).eq("league_id", leagueId).maybeSingle();
  return data as { id: string; first_name: string; last_name: string } | null;
}
