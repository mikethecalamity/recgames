import "server-only";
import { contactPeople, contactsFor, effectivePrivacy, type PrivacyColumns, type VisibleContact } from "./privacy";
import { resolveLink } from "./scores";
import { createAdminClient } from "./supabase/server";

interface Spot {
  team_id: string;
  player_id: string;
  is_captain: boolean;
  players: { first_name: string; last_name: string } | null;
  teams: { name: string } | null;
}

/** Every roster spot in the season, a page at a time (one request returns 1,000 rows at most). */
async function seasonRoster(db: ReturnType<typeof createAdminClient>, seasonId: string): Promise<Spot[]> {
  const out: Spot[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("team_players")
      .select("team_id, player_id, is_captain, players(first_name, last_name), teams(name)")
      .eq("season_id", seasonId)
      .order("team_id")
      .order("player_id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as unknown as Spot[]));
    if (data.length < 1000) return out;
  }
}

/**
 * The contacts a personal link may see: captains only (resolveLink already refuses expired, turned-off and archived
 * links, and reads captaincy from today's roster). Null: not a captain. Throws when a read fails.
 */
export async function captainContacts(token: unknown): Promise<{ teamId: string; people: VisibleContact[] } | null> {
  const person = await resolveLink(token);
  if (person?.role !== "captain" || person.archived) return null;
  const db = createAdminClient();
  const [org, rows] = await Promise.all([
    db.from("organizations").select("*").eq("id", person.league.org_id).single(),
    seasonRoster(db, person.seasonId),
  ]);
  if (org.error) throw new Error(org.error.message);
  const roster = rows.map((r) => ({
    playerId: r.player_id,
    teamId: r.team_id,
    teamName: r.teams?.name ?? "Team",
    name: r.players ? `${r.players.first_name} ${r.players.last_name}`.trim() : "Player",
    isCaptain: r.is_captain,
  }));
  const privacy = effectivePrivacy(org.data as PrivacyColumns & { multiple_leagues: boolean }, person.league as PrivacyColumns);
  // Only the allowed people's contacts are even read
  const ids = contactPeople(person, privacy, roster).map((p) => p.playerId);
  // In pieces: a long list of ids doesn't fit in one request's address
  const contacts: { player_id: string; phone: string | null; email: string | null }[] = [];
  for (let from = 0; from < ids.length; from += 200) {
    const { data, error } = await db
      .from("player_contacts")
      .select("player_id, phone, email")
      .in("player_id", ids.slice(from, from + 200));
    if (error) throw new Error(error.message);
    contacts.push(...data);
  }
  return { teamId: person.teamId!, people: contactsFor(person, privacy, roster, contacts) };
}
