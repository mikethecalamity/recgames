import "server-only";
import { contactPeople, contactsFor, effectivePrivacy, type PrivacyColumns, type VisibleContact } from "./privacy";
import { resolveLink } from "./scores";
import { createAdminClient } from "./supabase/server";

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
    db
      .from("team_players")
      .select("team_id, player_id, is_captain, players(first_name, last_name), teams(name)")
      .eq("season_id", person.seasonId)
      .limit(5000),
  ]);
  if (org.error) throw new Error(org.error.message);
  if (rows.error) throw new Error(rows.error.message);
  const roster = (
    rows.data as unknown as {
      team_id: string;
      player_id: string;
      is_captain: boolean;
      players: { first_name: string; last_name: string } | null;
      teams: { name: string } | null;
    }[]
  ).map((r) => ({
    playerId: r.player_id,
    teamId: r.team_id,
    teamName: r.teams?.name ?? "Team",
    name: r.players ? `${r.players.first_name} ${r.players.last_name}`.trim() : "Player",
    isCaptain: r.is_captain,
  }));
  const privacy = effectivePrivacy(org.data as PrivacyColumns & { multiple_leagues: boolean }, person.league as PrivacyColumns);
  // Only the allowed people's contacts are even read
  const ids = contactPeople(person, privacy, roster).map((p) => p.playerId);
  const contacts = ids.length
    ? await db.from("player_contacts").select("player_id, phone, email").in("player_id", ids)
    : { data: [], error: null };
  if (contacts.error) throw new Error(contacts.error.message);
  return { teamId: person.teamId!, people: contactsFor(person, privacy, roster, contacts.data ?? []) };
}
