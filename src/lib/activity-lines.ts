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

/** Settings by column */
const SETTINGS: Record<string, string> = {
  name: "Name",
  sport: "Sport",
  timezone: "Time zone",
  contact_rule: "Player contact info",
  name_sort: "Default sort",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  score_entry: "Who enters scores",
  scorecards_auto: "Automatic scorecards",
  scorecard_mode: "Scorecards",
  has_refs: "Has refs",
  scorecard_lead: "When scorecards go out",
  scorecard_remind: "Missing-score reminder",
  scorecard_days: "How long links work",
  scorecard_channel: "Text or email",
  scorecard_refs: "Refs' scorecards",
  scorecard_playoffs: "Playoff scorecards",
  show_captains: "Captains' names",
  tiebreakers: "Tiebreakers",
  standings_columns: "Standings columns",
  set_format: "Match format",
  sets_per_match: "Sets per match",
  team_count: "Max number of teams",
  period_scores: "Score by quarter or inning",
  captains_see_contact: "What captains see",
  captains_see_all_contacts: "Whose contacts captains see",
  public_last_names: "Last names",
};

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
  if (Array.isArray(d.changed)) return join(season, list(d.changed.map((k) => SETTINGS[String(k)] ?? "")));
  const name = str(d.name) || names.players.get(str(d.player_id)) || str(d.venue) || str(d.added) || str(d.renamed) || str(d.removed);
  // Which fields, not their values: values can be contact info
  const fields = Array.isArray(d.changes) ? list(d.changes.map((c) => (c as { label?: unknown } | null)?.label)) : "";
  return join(season, fields && name ? `${name} (${fields})` : name);
}

const IS_SETTING =
  /_settings_saved$|^league_(venues|playoffs)_|^season_(saved|overrides|venues|slots|dates|playoffs)|_address_changed$|^(logo|sponsor)_changed$|^custom_field_/;
const GAP = 30 * 60_000;

export interface GroupRow extends LineRow {
  at: string;
  user_id: string | null;
  league_id: string;
}

const seasonOf = (r: LineRow) => str(r.detail.season_id) || str(r.detail.season);

/** Rows (newest first) as blocks: one person doing the same thing, or changing settings, with under 30 minutes between. */
export function groupRows<R extends GroupRow>(rows: R[]): { settings: boolean; rows: R[] }[] {
  const what = (r: R) => (IS_SETTING.test(r.action) ? "settings" : r.action);
  const key = (r: R) => [r.user_id, r.league_id, what(r), seasonOf(r)].join();
  const groups: { settings: boolean; rows: R[] }[] = [];
  for (const r of rows) {
    const last = groups.at(-1)?.rows.at(-1);
    if (last && r.user_id && key(last) === key(r) && Date.parse(last.at) - Date.parse(r.at) < GAP) groups.at(-1)!.rows.push(r);
    else groups.push({ settings: what(r) === "settings", rows: [r] });
  }
  return groups;
}

/** What's in a block, one line per kind of change: "Changed league settings: Sport, Tiebreakers". The season is in its title. */
export function groupLines(rows: LineRow[], names: LineNames, kinds: Record<string, string>): string[] {
  const byKind = new Map<string, Set<string>>();
  for (const r of rows) {
    const kind = kinds[r.action] ?? "Made a change";
    const parts = byKind.get(kind) ?? new Set();
    const detail = activityDetail(r, { ...names, seasons: new Map() });
    for (const p of Array.isArray(r.detail.changed) ? detail.split(", ") : [detail]) if (p) parts.add(p);
    byKind.set(kind, parts);
  }
  return [...byKind].map(([kind, parts]) => (parts.size ? `${kind}: ${[...parts].join(", ")}` : kind));
}
