import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { bracketMatch, describeSource, gameName, secondFinal, type BracketRow } from "./games/brackets";
import type { ResultStatus } from "./games/scorecard";
import { publicName } from "./games/team-schedule";
import { publicRefs } from "./public-refs";
import type { League, Organization } from "./types";
import { venueLabel } from "./venue-label";
import { loadDivisions } from "./divisions";
import { divisionNames } from "./games/divisions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = BracketRow & {
  id: string;
  event_id: string;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  status: "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";
  result_status: ResultStatus;
  home_sets: number;
  away_sets: number;
  winner_team_id: string | null;
  periods?: unknown;
  exhibition?: boolean;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
  day: { plays_on: string } | null;
  court: { name: string; venue: Venue | null } | null;
  venue: Venue | null;
  event: {
    season: {
      id: string;
      slug: string;
      name: string;
      archived_at: string | null;
      logo_path?: string | null;
      league: League & { org: Organization };
    } | null;
  };
};
interface Venue {
  name: string;
  nickname: string | null;
  address: string | null;
}

/** The rows, or a throw: a failed read is never "nothing there". */
function ok<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(`Couldn't read the match: ${error.message}`);
  return data as T;
}

/** One game and what its page shows, as `db` may see it (row-level security): null when it isn't there for this visitor. */
export async function loadMatch(db: SupabaseClient, id: string) {
  if (!UUID.test(id)) return null;
  const match = ok<Row | null>(
    await db
      .from("matches")
      .select(
        `*, match_sets(set_number, home_points, away_points), day:event_days!day_id(plays_on),
         court:courts!court_id(name, venue:venues(name, nickname, address)), venue:venues!venue_id(name, nickname, address),
         event:events!event_id!inner(season:seasons!season_id!inner(*, league:leagues!league_id!inner(*, org:organizations!org_id!inner(*))))`,
      )
      .eq("id", id)
      .maybeSingle(),
  );
  const season = match?.event.season;
  if (!match || !season) return null;
  const { league } = season;

  const [teams, names, refs, divisions, brackets, bracketRows] = await Promise.all([
    db
      .from("teams")
      .select("id, name, color")
      .eq("season_id", season.id)
      .then(ok<{ id: string; name: string; color: string | null }[]>),
    // Names as this visitor may see them, like the team page
    db
      .rpc("public_roster", { p_season: season.id })
      .then(ok<{ team_id: string; first_name: string; last_name: string; is_captain: boolean }[]>),
    publicRefs(db, season.id),
    loadDivisions(db, season),
    match.bracket_key
      ? db
          .from("brackets")
          .select("key, name")
          .eq("event_id", match.event_id)
          .then(ok<{ key: string; name: string }[]>)
      : [],
    match.bracket_key
      ? db
          .from("matches")
          .select(
            "bracket_key, part, bracket_round, position, home_source, away_source, if_necessary, format, sets, home_team_id, winner_team_id",
          )
          .eq("event_id", match.event_id)
          .not("bracket_key", "is", null)
          .limit(3000)
          .then(ok<(BracketRow & { home_team_id: string | null; winner_team_id: string | null })[]>)
      : [],
  ]);
  const all = bracketRows.map(bracketMatch);
  const bracketName = new Map(brackets.map((b) => [b.key, b.name]));
  const own = match.bracket_key ? bracketMatch(match) : null;
  const second = secondFinal(match, bracketRows);
  const cross = divisionNames(divisions, match.home_team_id, match.away_team_id);
  const side = (which: "home" | "away") => {
    const teamId = match[`${which}_team_id`];
    const team = teams.find((t) => t.id === teamId);
    const source = match[`${which}_source`];
    return {
      id: teamId,
      name:
        team?.name ??
        (source
          ? describeSource(
              source,
              all,
              bracketName,
              own?.bracket,
              divisions?.list.map((d) => d.name),
            )
          : "To be set"),
      color: team?.color ?? null,
      division: cross?.[which] ?? null,
      roster: names
        .filter((p) => p.team_id === teamId)
        .map((p) => ({ name: publicName(p), captain: p.is_captain }))
        .sort((a, b) => Number(b.captain) - Number(a.captain) || a.name.localeCompare(b.name)),
    };
  };
  const venue = match.court?.venue ?? match.venue;
  return {
    org: league.org,
    league,
    season,
    match,
    home: side("home"),
    away: side("away"),
    label: own
      ? `${bracketName.get(own.bracket) ?? "Playoffs"} · ${second === "yes" ? gameName(own, all).replace(" (if needed)", "") : gameName(own, all)}`
      : match.exhibition
        ? "Exhibition"
        : cross
          ? "Cross-division"
          : null,
    /** The label is only information: gray */
    quiet: !own && !match.exhibition,
    date: match.day?.plays_on ?? null,
    place: venueLabel(venue, match.court?.name) || null,
    address: venue?.address ?? null,
    ref: refs.get(match.id),
    second,
  };
}
