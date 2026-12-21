import type { SupabaseClient } from "@supabase/supabase-js";
import { photoUrl } from "./photos";
import type { SponsorTile } from "./sponsor-tile";

export const SPONSORS_MODES = ["none", "league", "add", "own"] as const;
export type SponsorsMode = (typeof SPONSORS_MODES)[number];

export interface SponsorRow {
  id: string;
  org_id: string;
  league_id: string | null;
  season_id: string | null;
  name: string;
  link_url: string | null;
  logo_path: string;
  tile: SponsorTile;
  sort_order: number;
}

/** What a page shows for one sponsor */
export interface Sponsor {
  id: string;
  name: string;
  url: string | null;
  logoUrl: string;
  tile: SponsorTile;
}

export const toSponsor = (r: SponsorRow): Sponsor => ({
  id: r.id,
  name: r.name,
  url: r.link_url,
  logoUrl: photoUrl(r.logo_path)!,
  tile: r.tile,
});

type Org = { id: string; multiple_leagues: boolean };
type Logo = { logo_path?: string | null };

/**
 * The logo to show: the season's, else the league's, else the organization's. With one league the organization's
 * page is the league home, so the league has no logo of its own.
 */
export const logoPathFor = (org: Org & Logo, league?: Logo | null, season?: Logo | null): string | null =>
  season?.logo_path || (org.multiple_leagues && league?.logo_path) || org.logo_path || null;

/**
 * Which of `rows` (in display order) show. A league shows its own list when the organization runs several leagues
 * and it has one, else the organization's. A season follows its mode.
 */
export function pickSponsors(
  rows: SponsorRow[],
  org: Org,
  leagueId?: string | null,
  season?: { id: string; sponsors_mode?: SponsorsMode | null } | null,
): SponsorRow[] {
  const mode = season?.sponsors_mode ?? "league";
  const own = season ? rows.filter((r) => r.season_id === season.id) : [];
  if (mode === "none") return [];
  if (mode === "own") return own;
  const shared = rows.filter((r) => !r.season_id);
  const ofLeague = org.multiple_leagues && leagueId ? shared.filter((r) => r.league_id === leagueId) : [];
  const league = ofLeague.length ? ofLeague : shared.filter((r) => !r.league_id);
  return mode === "add" ? [...league, ...own] : league;
}

/** The organization's and leagues' lists, plus one season's own. Empty before the sponsors migration lands. */
async function loadRows(db: SupabaseClient, orgId: string, seasonId?: string) {
  const q = db.from("sponsors").select("*").eq("org_id", orgId);
  const { data } = await (seasonId ? q.or(`season_id.is.null,season_id.eq.${seasonId}`) : q.is("season_id", null))
    .order("sort_order")
    .order("created_at")
    .returns<SponsorRow[]>();
  return data ?? [];
}

/** What a public page shows. */
export async function loadSponsors(
  db: SupabaseClient,
  org: Org,
  leagueId?: string | null,
  season?: { id: string; sponsors_mode?: SponsorsMode | null } | null,
): Promise<Sponsor[]> {
  return pickSponsors(await loadRows(db, org.id, season?.id), org, leagueId, season).map(toSponsor);
}

/** Just one list (what its editor shows): the organization's, a league's or a season's own. */
export async function loadSponsorList(db: SupabaseClient, orgId: string, leagueId: string | null, seasonId: string | null) {
  const rows = await loadRows(db, orgId, seasonId ?? undefined);
  return rows.filter((r) => r.season_id === seasonId && (seasonId !== null || r.league_id === leagueId)).map(toSponsor);
}
