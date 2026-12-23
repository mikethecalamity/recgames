import "server-only";
import { venueLabel } from "./venue-label";
import type { SupabaseClient } from "@supabase/supabase-js";
import { gameName, type BracketMatch, type Source } from "./games/brackets";
import { standingsMatches, type PlayedMatch } from "./games/season-playoffs";
import { sportOf } from "./games/sports";
import { standings, streakText, type StandingRow, type Tiebreaker } from "./games/standings";
import { matchMinutes, publicName } from "./games/team-schedule";
import { publicRefs } from "./public-refs";
import type { League, Organization } from "./types";

export interface TeamGame {
  /** null = a playoff night whose games aren't set yet */
  id: string | null;
  date: string | null;
  startsAt: string | null;
  opponentId: string | null;
  opponent: string;
  /** "RP Court 1" */
  place: string | null;
  venue: string | null;
  court: string | null;
  address: string | null;
  status: "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";
  /** "Finals · Semifinal" */
  playoff: string | null;
  result: "W" | "L" | "T" | null;
  /** This team's first: "2–1" and "25–20, 18–25" */
  score: string | null;
  sets: string;
  minutes: number;
  /** Their name as this visitor may see it */
  ref?: string;
}

interface MatchRow {
  id: string;
  day_id: string | null;
  court_id: string | null;
  venue_id?: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  status: TeamGame["status"];
  home_sets: number;
  away_sets: number;
  winner_team_id: string | null;
  bracket_id: string | null;
  bracket_key: string | null;
  part: BracketMatch["part"] | null;
  bracket_round: number | null;
  position: number | null;
  home_source: Source | null;
  away_source: Source | null;
  if_necessary: boolean;
  format: "fixed" | "best_of";
  sets: number;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
}
interface Venue {
  id: string;
  name: string;
  nickname: string | null;
  address: string | null;
}

/** The rows, or a throw: a failed read is never "nothing there". */
function ok<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(`Couldn't read the team: ${error.message}`);
  return data as T;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A team, its season and its games, as `db` may see them (row-level security): null when it isn't there for this
 * visitor. Reads names only, never contacts.
 */
export async function loadTeam(db: SupabaseClient, teamId: string) {
  if (!UUID.test(teamId)) return null;
  const team = ok<{
    id: string;
    name: string;
    season_id: string;
    division_id: string | null;
    color: string | null;
  } | null>(await db.from("teams").select("id, name, season_id, division_id, color").eq("id", teamId).maybeSingle());
  if (!team) return null;
  const season = ok<{ id: string; league_id: string; slug: string; name: string; is_private: boolean } | null>(
    await db.from("seasons").select("*").eq("id", team.season_id).maybeSingle(),
  );
  if (!season) return null;
  const league = ok<(League & { playoffs?: unknown }) | null>(
    await db.from("leagues").select("*").eq("id", season.league_id).maybeSingle(),
  );
  if (!league) return null;
  const org = ok<Organization | null>(await db.from("organizations").select("*").eq("id", league.org_id).maybeSingle());
  if (!org) return null;

  const [teams, divisions, event, names] = await Promise.all([
    db
      .from("teams")
      .select("id, name, division_id")
      .eq("season_id", season.id)
      .then(ok<{ id: string; name: string; division_id: string | null }[]>),
    db
      .from("divisions")
      .select("id, name")
      .eq("season_id", season.id)
      .then(ok<{ id: string; name: string }[]>),
    db
      .from("events")
      .select("*")
      .eq("season_id", season.id)
      .maybeSingle()
      .then(ok<{ id: string; tiebreakers: Tiebreaker[] | null; playoffs?: unknown } | null>),
    // Names as this visitor may see them: the public can't read players, and last names follow the league's setting
    db
      .rpc("public_roster", { p_season: season.id })
      .then(ok<{ team_id: string; first_name: string; last_name: string; is_captain: boolean }[]>),
  ]);
  const eid = event?.id;
  const [matches, days, slots, brackets] = eid
    ? await Promise.all([
        db
          .from("matches")
          .select("*, match_sets(set_number, home_points, away_points)")
          .eq("event_id", eid)
          .limit(3000)
          .then(ok<MatchRow[]>),
        db
          .from("event_days")
          .select("id, plays_on, is_playoffs, is_blackout")
          .eq("event_id", eid)
          .order("plays_on")
          .then(ok<{ id: string; plays_on: string; is_playoffs: boolean; is_blackout: boolean }[]>),
        db
          .from("event_slots")
          .select("starts_at, weekday")
          .eq("event_id", eid)
          .then(ok<{ starts_at: string; weekday: number | null }[]>),
        db
          .from("brackets")
          .select("id, key, name, division_id")
          .eq("event_id", eid)
          .then(ok<{ id: string; key: string; name: string; division_id: string | null }[]>),
      ])
    : [[], [], [], []];

  const refs = await publicRefs(db, season.id);
  const mine = matches.filter((m) => m.home_team_id === team.id || m.away_team_id === team.id);
  const ids = (list: (string | null | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];
  const courtIds = ids(mine.map((m) => m.court_id));
  const courts = courtIds.length
    ? ok<{ id: string; name: string; venue_id: string }[]>(await db.from("courts").select("id, name, venue_id").in("id", courtIds))
    : [];
  const venueIds = ids([...courts.map((c) => c.venue_id), ...mine.map((m) => m.venue_id)]);
  const venues = venueIds.length ? ok<Venue[]>(await db.from("venues").select("*").in("id", venueIds)) : [];

  const tz = league.timezone;
  const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  const dayOf = new Map(days.map((d) => [d.id, d.plays_on]));
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const bracketName = new Map(brackets.map((b) => [b.key, b.name]));
  const asMatch = (r: MatchRow): BracketMatch => ({
    key: r.bracket_key!,
    bracket: r.bracket_key!.split(":")[0],
    part: r.part!,
    round: r.bracket_round!,
    position: r.position!,
    home: r.home_source ?? { kind: "bye" },
    away: r.away_source ?? { kind: "bye" },
    format: { kind: r.format, sets: r.sets },
    ...(r.if_necessary && { ifNecessary: true }),
  });
  const bracketRows = matches.filter((r) => r.bracket_key && r.part && r.bracket_round && r.position);
  const everything = bracketRows.map(asMatch);
  const playoffSettings = event?.playoffs ?? league.playoffs;

  const games: TeamGame[] = mine.map((m) => {
    const home = m.home_team_id === team.id;
    const opponentId = home ? m.away_team_id : m.home_team_id;
    const court = courts.find((c) => c.id === m.court_id);
    const venue = venues.find((v) => v.id === (court?.venue_id ?? m.venue_id));
    const played = m.status === "final" || m.status === "forfeit";
    const [us, them] = home ? [m.home_sets, m.away_sets] : [m.away_sets, m.home_sets];
    let playoff: string | null = null;
    if (m.bracket_key && m.part) {
      const b = asMatch(m);
      playoff = `${bracketName.get(b.bracket) ?? "Playoffs"} · ${gameName(b, everything)}`;
    }
    return {
      id: m.id,
      ref: refs.get(m.id),
      date: (m.day_id ? dayOf.get(m.day_id) : undefined) ?? (m.starts_at ? localDate.format(new Date(m.starts_at)) : null),
      startsAt: m.starts_at,
      opponentId,
      opponent: opponentId ? (teamName.get(opponentId) ?? "Team") : "TBD",
      place: venueLabel(venue, court?.name) || null,
      venue: venue?.name ?? null,
      court: court?.name ?? null,
      address: venue?.address ?? null,
      status: m.status,
      playoff,
      result: played ? (m.winner_team_id === team.id ? "W" : m.winner_team_id ? "L" : "T") : null,
      score: played ? `${us}–${them}` : null,
      sets: [...m.match_sets]
        .sort((a, b) => a.set_number - b.set_number)
        .map((s) => (home ? `${s.home_points}–${s.away_points}` : `${s.away_points}–${s.home_points}`))
        .join(", "),
      minutes: matchMinutes(slots, playoffSettings, m.bracket_key?.split(":")[0] ?? null, m.sets),
    };
  });

  // Until any playoff game has a team, the playoff nights are everyone's, opponent unknown
  const ownBrackets = new Set(brackets.filter((b) => !b.division_id || b.division_id === team.division_id).map((b) => b.id));
  const open = bracketRows.filter((r) => ownBrackets.has(r.bracket_id!));
  if (open.length && open.every((r) => !r.home_team_id && !r.away_team_id)) {
    for (const d of days.filter((d) => d.is_playoffs && !d.is_blackout)) {
      games.push({
        id: null,
        date: d.plays_on,
        startsAt: null,
        opponentId: null,
        opponent: "TBD",
        place: null,
        venue: null,
        court: null,
        address: null,
        status: "scheduled",
        playoff: "Playoffs",
        result: null,
        score: null,
        sets: "",
        minutes: 0,
      });
    }
  }
  games.sort((a, b) => (a.date ?? "~").localeCompare(b.date ?? "~") || (a.startsAt ?? "~").localeCompare(b.startsAt ?? "~"));

  // Ranked as the season page does: within the team's division, on regular-season games
  const sport = sportOf(league.sport);
  const known = new Set(divisions.map((d) => d.id));
  const group = (id: string | null) => (id && known.has(id) ? id : null);
  const peers = teams.filter((t) => group(t.division_id) === group(team.division_id)).map((t) => t.id);
  const played = matches.filter(
    (r) => !r.bracket_id && !r.bracket_key && (r.status === "final" || r.status === "forfeit") && r.home_team_id && r.away_team_id,
  ) as unknown as PlayedMatch[];
  const table: StandingRow[] = standings(
    peers,
    standingsMatches(played, sport.ties),
    event?.tiebreakers ?? (league.tiebreakers as Tiebreaker[]),
    sport.scoring === "sets" ? "sets" : "wins",
  );

  // Until every game is played, playoffs included
  const streak = matches.some((r) => r.status === "scheduled") ? streakText(games.flatMap((g) => g.result ?? [])) : null;

  return {
    org,
    league,
    season,
    streak,
    isPrivate: org.is_private || league.is_private || season.is_private,
    team: { id: team.id, name: team.name, color: team.color },
    division: divisions.find((d) => d.id === team.division_id)?.name ?? null,
    standing: table.find((r) => r.team === team.id) ?? null,
    teamsRanked: table.length,
    roster: names
      .filter((p) => p.team_id === team.id)
      .map((p) => ({ name: publicName(p), captain: p.is_captain }))
      .sort((a, b) => Number(b.captain) - Number(a.captain) || a.name.localeCompare(b.name)),
    games,
  };
}
