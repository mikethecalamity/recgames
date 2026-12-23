import type { SupabaseClient } from "@supabase/supabase-js";
import { everyRow } from "./paged";
import { effectivePrivacy, shortName, type PrivacyColumns } from "./privacy";

/**
 * Each game's ref by name, as this visitor may see it (public_refs follows refFor, the season's privacy and the
 * last-name setting). A failed read is logged and shows no refs: the line is extra, the schedule isn't.
 */
export async function publicRefs(db: SupabaseClient, seasonId: string): Promise<Map<string, string>> {
  try {
    const rows = await everyRow<{ match_id: string; name: string }>((from, to) =>
      db.rpc("public_refs", { p_season: seasonId }).range(from, to),
    );
    return firstNames(new Map(rows.map((r) => [r.match_id, r.name])));
  } catch (e) {
    console.error("Couldn't load the refs", e);
    return new Map();
  }
}

/**
 * "Pat", or "Pat G" when two refs here share a first name, like captains (captainNames). Full last names, which admins
 * and leagues that show them get, stay.
 */
export function firstNames(refs: Map<string, string>): Map<string, string> {
  const first = (name: string) => name.replace(/ \p{L}\.$/u, "");
  const people = [...new Set(refs.values())].map((n) => first(n).toLowerCase());
  const shared = (name: string) => people.filter((p) => p === first(name).toLowerCase()).length > 1;
  return new Map([...refs].map(([id, name]) => [id, first(name) !== name && shared(name) ? name.slice(0, -1) : first(name)]));
}

/**
 * The same for a personal link, which signs nobody in: the secret-key client, after the link was checked, with the
 * refs already picked (match id → official id). Last names follow the same setting.
 */
export async function linkRefNames(
  db: SupabaseClient,
  league: PrivacyColumns & { org_id: string; has_refs?: boolean },
  picked: [string, string | null][],
): Promise<Map<string, string>> {
  const ids = [...new Set(picked.flatMap(([, id]) => id ?? []))];
  if (!ids.length || league.has_refs === false) return new Map();
  const [officials, org] = await Promise.all([
    db.from("officials").select("id, players(first_name, last_name)").in("id", ids),
    db.from("organizations").select("*").eq("id", league.org_id).single(),
  ]);
  if (officials.error || org.error) {
    console.error("Couldn't load the refs", officials.error ?? org.error);
    return new Map();
  }
  const full = effectivePrivacy(org.data, league).publicLastNames;
  const names = new Map(
    (officials.data as unknown as { id: string; players: { first_name: string; last_name: string } | null }[]).flatMap((o) =>
      o.players
        ? [[o.id, full ? `${o.players.first_name} ${o.players.last_name}`.trim() : shortName(o.players.first_name, o.players.last_name)]]
        : [],
    ) as [string, string][],
  );
  return new Map(picked.flatMap(([match, id]) => (id && names.has(id) ? [[match, names.get(id)!] as const] : [])));
}
