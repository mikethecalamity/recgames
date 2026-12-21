/** What an Activity row says after the person's name. Names and counts only: never emails or phone numbers. */

export interface LineRow {
  action: string;
  detail: Record<string, unknown>;
}

export interface LineNames {
  /** Admins by user id */
  admins: Map<string, string>;
  players: Map<string, string>;
  seasons: Map<string, string>;
}

const str = (v: unknown) => (typeof v === "string" && v && !v.includes("@") ? v : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean).join(", ") : "");

export function activityDetail({ action, detail: d }: LineRow, names: LineNames): string {
  const season = names.seasons.get(str(d.season_id) || str(d.season)) ?? "";
  const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  if (action.endsWith("_visibility")) return join(season, typeof d.is_private === "boolean" ? (d.is_private ? "private" : "public") : "");
  if (action === "season_archived") return join(season, d.archived ? "archived" : "restored");
  if (/^(org_)?admin_(added|invited|role_changed|removed)$/.test(action)) {
    const who = names.admins.get(str(d.user_id)) ?? "";
    const role = d.role === "owner" ? "as an owner" : d.role === "admin" ? "as an admin" : "";
    return [who, role].filter(Boolean).join(" ");
  }
  if (action === "players_merged") return str(d.name) && str(d.merged) ? `${str(d.merged)} into ${str(d.name)}` : "";
  if (action === "players_active") return join(d.active ? "Active" : "Inactive", list(d.names));
  if (action === "players_imported") return join(d.added ? `${d.added} added` : "", d.updated ? `${d.updated} updated` : "");
  const name = str(d.name) || names.players.get(str(d.player_id)) || str(d.venue) || str(d.added) || str(d.renamed) || str(d.removed);
  // Which fields, not their values: values can be contact info
  const fields = Array.isArray(d.changes) ? list(d.changes.map((c) => (c as { label?: unknown } | null)?.label)) : "";
  return join(season, fields && name ? `${name} (${fields})` : name);
}
