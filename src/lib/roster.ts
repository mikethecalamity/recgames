import "server-only";
import { cleanEmail, isUuid } from "./accounts";
import { contactRuleError } from "./organizations";
import { normalizePhone } from "./games/team-import";
import { uniquePlayerSlug, type KnownPlayer } from "./player-match";
import type { createClient } from "./supabase/server";
import type { ContactRule } from "./types";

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

/** A player's name, email and phone from a form, checked against the organization's contact rule. */
export function readContact(fd: FormData, rule: ContactRule): { contact: Contact } | { error: string } {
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
  const missing = contactRuleError(rule, { email, phone });
  if (missing) return { error: missing };
  return { contact: { first_name, last_name, email, phone } };
}

/** The player who already has this email in the organization (other than `exceptId`), if any. */
export async function emailOwner(db: Db, orgId: string, email: string, exceptId?: string): Promise<string | null> {
  const { data } = await db.from("player_contacts").select("player_id").eq("org_id", orgId).eq("email", email).limit(2);
  return data?.find((r) => r.player_id !== exceptId)?.player_id ?? null;
}

/** Creates a player (and contact) in the organization. Returns the id, or an error message. */
export async function createPlayer(db: Db, orgId: string, c: Contact): Promise<{ id: string } | { error: string }> {
  if (c.email && (await emailOwner(db, orgId, c.email))) return { error: `Someone in this organization already has the email ${c.email}.` };
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: taken } = await db
      .from("players")
      .select("slug")
      .eq("org_id", orgId)
      .ilike("slug", `${uniquePlayerSlug(c.first_name, c.last_name, new Set())}%`);
    const slug = uniquePlayerSlug(c.first_name, c.last_name, new Set((taken ?? []).map((r) => String(r.slug))));
    const { data, error } = await db
      .from("players")
      .insert({ org_id: orgId, slug, first_name: c.first_name, last_name: c.last_name })
      .select("id")
      .single();
    if (error?.code === "23505") continue; // slug taken a moment ago: pick again
    if (error || !data) return { error: "Couldn't add the player." };
    if (c.email || c.phone) {
      const { error: ce } = await db.from("player_contacts").insert({ player_id: data.id, email: c.email, phone: c.phone });
      if (ce) {
        await db.from("players").delete().eq("id", data.id);
        return {
          error:
            ce.code === "23505" ? `Someone in this organization already has the email ${c.email}.` : "Couldn't save their contact info.",
        };
      }
    }
    return { id: data.id };
  }
  return { error: "Couldn't pick an address for that player. Try again." };
}

/** Every player in the organization, a page at a time (one read returns 1,000 at most). Null if any page fails. */
export async function allPlayers(supabase: Db, orgId: string): Promise<(KnownPlayer & { active: boolean })[] | null> {
  const out: (KnownPlayer & { active: boolean })[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("players")
      .select("id, slug, first_name, last_name, active")
      .eq("org_id", orgId)
      .order("id")
      .range(from, from + 999)
      .returns<(KnownPlayer & { active: boolean })[]>();
    if (error) return null;
    out.push(...data);
    if (data.length < 1000) return out;
  }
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

export async function playerInOrg(db: Db, orgId: string, playerId: string) {
  if (!isUuid(playerId)) return null;
  const { data } = await db.from("players").select("id, first_name, last_name").eq("id", playerId).eq("org_id", orgId).maybeSingle();
  return data as { id: string; first_name: string; last_name: string } | null;
}
