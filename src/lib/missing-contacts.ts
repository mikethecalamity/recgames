import "server-only";
import { contactRuleError } from "./organizations";
import type { createClient } from "./supabase/server";
import type { ContactRule } from "./types";

/** Players on this season's teams without the contact info the organization asks for, by name. For admins only. */
export async function missingContacts(db: Awaited<ReturnType<typeof createClient>>, seasonId: string, rule: ContactRule) {
  const { data } = await db
    .from("team_players")
    .select("players(id, first_name, last_name, player_contacts(email, phone))")
    .eq("season_id", seasonId)
    .returns<
      {
        players: {
          id: string;
          first_name: string;
          last_name: string;
          player_contacts: { email: string | null; phone: string | null } | null;
        } | null;
      }[]
    >();
  return (data ?? [])
    .flatMap(({ players: p }) =>
      p && contactRuleError(rule, p.player_contacts ?? { email: null, phone: null })
        ? [{ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() }]
        : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}
