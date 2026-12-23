import type { SupabaseClient } from "@supabase/supabase-js";
import { photoUrl } from "./photos";
import type { SponsorTile } from "./sponsor-tile";

/** How a level's sponsors combine with those of the level above ("org" for a league, "league" for a season) */
export const SPONSORS_MODES = { league: ["none", "org", "add", "own"], season: ["none", "league", "add", "own"] } as const;
export type SponsorsMode = (typeof SPONSORS_MODES)["league" | "season"][number];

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
type Level = { id: string; sponsors_mode?: SponsorsMode | null } | null;
type Logo = { logo_path?: string | null };

/**
 * The logo to show: the season's, else the league's, else the organization's. With one league the organization's
 * page is the league home, so the league has no logo of its own.
 */
export const logoPathFor = (org: Org & Logo, league?: Logo | null, season?: Logo | null): string | null =>
  season?.logo_path || (org.multiple_leagues && league?.logo_path) || org.logo_path || null;

/**
 * Which of `rows` (in display order) show: the organization's, changed by the league's mode (when there are several
 * leagues), then by the season's. private.freeze_season_sponsors does the same.
 */
export function pickSponsors(rows: SponsorRow[], org: Org, league?: Level, season?: Level): SponsorRow[] {
  const combine = (above: SponsorRow[], mode: SponsorsMode | null | undefined, own: SponsorRow[]) =>
    mode === "none" ? [] : mode === "own" ? own : mode === "add" ? [...above, ...own] : above;
  const shared = rows.filter((r) => !r.season_id);
  const ofOrg = shared.filter((r) => !r.league_id);
  const own = shared.filter((r) => r.league_id === league?.id);
  const ofLeague = org.multiple_leagues && league ? combine(ofOrg, league.sponsors_mode, own) : ofOrg;
  return season
    ? combine(
        ofLeague,
        season.sponsors_mode,
        rows.filter((r) => r.season_id === season.id),
      )
    : ofLeague;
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
export async function loadSponsors(db: SupabaseClient, org: Org, league?: Level, season?: Level): Promise<Sponsor[]> {
  return pickSponsors(await loadRows(db, org.id, season?.id), org, league, season).map(toSponsor);
}

/** Just one list (what its editor shows): the organization's, a league's or a season's own. */
export async function loadSponsorList(db: SupabaseClient, orgId: string, leagueId: string | null, seasonId: string | null) {
  const rows = await loadRows(db, orgId, seasonId ?? undefined);
  return rows.filter((r) => r.season_id === seasonId && (seasonId !== null || r.league_id === leagueId)).map(toSponsor);
}
