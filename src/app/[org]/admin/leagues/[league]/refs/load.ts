import { contactNeed } from "@/lib/organizations";
import type { createClient } from "@/lib/supabase/server";
import type { ContactRule } from "@/lib/types";

export type Db = Awaited<ReturnType<typeof createClient>>;

/** A failed read must never look like "nothing there". */
export function must<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(`Couldn't load refs: ${error.message}`);
  return data as T;
}

export interface Ref {
  id: string;
  playerId: string;
  name: string;
  active: boolean;
  /** "Needs a phone number"… when the organization asks for contact info they don't have */
  needs: string | null;
  hasEmail: boolean;
  /** For the league's Referees page only: never passed to a browser component */
  phone: string | null;
  email: string | null;
}

/** The league's refs, by name. For admins only. */
export async function leagueRefs(db: Db, leagueId: string, rule: ContactRule): Promise<Ref[]> {
  const rows = must<
    {
      active: boolean;
      officials: {
        id: string;
        player_id: string;
        players: { first_name: string; last_name: string; player_contacts: { email: string | null; phone: string | null } | null } | null;
      };
    }[]
  >(
    await db
      .from("league_officials")
      .select("active, officials!inner(id, player_id, players(first_name, last_name, player_contacts(email, phone)))")
      .eq("league_id", leagueId),
  );
  return rows
    .map(({ active, officials: o }) => ({
      id: o.id,
      playerId: o.player_id,
      name: `${o.players?.first_name ?? ""} ${o.players?.last_name ?? ""}`.trim() || "Unknown",
      active,
      needs: contactNeed(rule, o.players?.player_contacts ?? { email: null, phone: null }),
      hasEmail: !!o.players?.player_contacts?.email,
      phone: o.players?.player_contacts?.phone ?? null,
      email: o.players?.player_contacts?.email ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const needsContact = (n: number) => `⚠ ${n === 1 ? "1 ref needs" : `${n} refs need`} contact info`;
