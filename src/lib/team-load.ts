import "server-only";
import { LAST, venueLabel } from "./venue-label";
import type { SupabaseClient } from "@supabase/supabase-js";
import { bracketMatch, gameName, secondFinal, type BracketRow } from "./games/brackets";
import { loadDivisions } from "./divisions";
import { asCounted, crossDivision, groups } from "./games/divisions";
import { countedMatches, standingsMatches } from "./games/season-playoffs";
import { sportOf } from "./games/sports";
import { standings, streakText, type StandingRow, type Tiebreaker } from "./games/standings";
import { matchMinutes, playoffNights, publicName } from "./games/team-schedule";
import { publicRefs } from "./public-refs";
import type { League, Organization } from "./types";

export interface TeamGame {
  /** null = a playoff night this team may play on, its game not known yet */
  id: string | null;
  /** That night's game day (or its date), only when id is null */
  night?: string;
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
  /** "Finals · Semifinal", or "Exhibition" */
  label: string | null;
  /** "Finals": the bracket alone, or "Playoffs" for a night several share. Unset for a game outside the playoffs */
  bracket?: string;
  /** Doesn't count in the standings or the streak */
  exhibition?: boolean;
  result: "W" | "L" | "T" | null;
  /** This team's first: "2–1" and "25–20, 18–25" */
  score: string | null;
  sets: string;
  minutes: number;
  /** Their name as this visitor may see it */
  ref?: string;
}

interface MatchRow extends BracketRow {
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
  exhibition?: boolean;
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
    color: string | null;
  } | null>(await db.from("teams").select("id, name, season_id, color").eq("id", teamId).maybeSingle());
  if (!team) return null;
  const season = ok<{ id: string; league_id: string; slug: string; name: string; is_private: boolean; logo_path?: string | null } | null>(
    await db.from("seasons").select("*").eq("id", team.season_id).maybeSingle(),
  );
  if (!season) return null;
  const league = ok<(League & { playoffs?: unknown }) | null>(
    await db.from("leagues").select("*").eq("id", season.league_id).maybeSingle(),
  );
  if (!league) return null;
  const org = ok<Organization | null>(await db.from("organizations").select("*").eq("id", league.org_id).maybeSingle());
  if (!org) return null;

  const [teams, event, names] = await Promise.all([
    db
      .from("teams")
      .select("id, name")
      .eq("season_id", season.id)
      .order("name")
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
          .select("key, name")
          .eq("event_id", eid)
          .then(ok<{ key: string; name: string }[]>),
      ])
    : [[], [], [], []];

  const [refs, divisions] = await Promise.all([publicRefs(db, season.id), loadDivisions(db, season)]);
  const division = divisions?.list.find((d) => d.id === divisions.of.get(team.id)) ?? null;
  const mine = matches.filter((m) => m.home_team_id === team.id || m.away_team_id === team.id);
  const ids = (list: (string | null | undefined)[]) => [...new Set(list.filter((x): x is string => !!x))];
  // Every playoff game's place too, for the nights the team may still play on
  const placed = [...mine, ...matches.filter((m) => m.bracket_key)];
  const courtIds = ids(placed.map((m) => m.court_id));
  const courts = courtIds.length
    ? ok<{ id: string; name: string; venue_id: string }[]>(await db.from("courts").select("id, name, venue_id").in("id", courtIds))
    : [];
  const venueIds = ids([...courts.map((c) => c.venue_id), ...placed.map((m) => m.venue_id)]);
  const venues = venueIds.length ? ok<Venue[]>(await db.from("venues").select("*").in("id", venueIds)) : [];

  const sport = sportOf(league.sport);
  const tz = league.timezone;
  const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: tz });
  const dayOf = new Map(days.map((d) => [d.id, d.plays_on]));
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const bracketName = new Map(brackets.map((b) => [b.key, b.name]));
  const bracketRows = matches.filter((r) => r.bracket_key && r.part && r.bracket_round && r.position);
  const everything = bracketRows.map(bracketMatch);
  // A second final that wasn't needed isn't a game anyone has
  const real = mine.filter((m) => secondFinal(m, bracketRows) !== "no");
  const playoffSettings = event?.playoffs ?? league.playoffs;

  const games: TeamGame[] = real.map((m) => {
    const home = m.home_team_id === team.id;
    const opponentId = home ? m.away_team_id : m.home_team_id;
    const court = courts.find((c) => c.id === m.court_id);
    const venue = venues.find((v) => v.id === (court?.venue_id ?? m.venue_id));
    const played = m.status === "final" || m.status === "forfeit";
    // A single-score sport's score is its one set's points
    const points = m.status === "final" && sport.scoring !== "sets" ? m.match_sets[0] : undefined;
    const [h, a] = points ? [points.home_points, points.away_points] : [m.home_sets, m.away_sets];
    const [us, them] = home ? [h, a] : [a, h];
    let label = m.exhibition ? "Exhibition" : null;
    let bracket: string | undefined;
    if (m.bracket_key && m.part) {
      const b = bracketMatch(m);
      bracket = bracketName.get(b.bracket) ?? "Playoffs";
      label = `${bracket} · ${gameName(b, everything).replace(" (if needed)", "")}`;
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
      label,
      bracket,
      exhibition:
        m.exhibition || (!!divisions && !divisions.counts && crossDivision(divisions, m.home_team_id, m.away_team_id) && !m.bracket_id),
      result: played ? (m.winner_team_id === team.id ? "W" : m.winner_team_id ? "L" : "T") : null,
      score: played ? `${us}–${them}` : null,
      sets: (sport.scoring === "sets" ? [...m.match_sets] : [])
        .sort((a, b) => a.set_number - b.set_number)
        .map((s) => (home ? `${s.home_points}–${s.away_points}` : `${s.away_points}–${s.home_points}`))
        .join(", "),
      minutes: matchMinutes(slots, playoffSettings, m.bracket_key?.split(":")[0] ?? null, m.sets),
    };
  });

  // Playoff nights they may play on: one row a night, for its whole length, until their game is known
  const length = (m: MatchRow) => matchMinutes(slots, playoffSettings, m.bracket_key!.split(":")[0], m.sets);
  const placeholder = (night: string, over: Partial<TeamGame>): TeamGame => ({
    id: null,
    night,
    date: dayOf.get(night) ?? night,
    startsAt: null,
    opponentId: null,
    opponent: "TBD",
    place: null,
    venue: null,
    court: null,
    address: null,
    status: "scheduled",
    label: "Playoffs",
    result: null,
    score: null,
    sets: "",
    minutes: 0,
    ...over,
  });
  const today = localDate.format(new Date());
  const open = days.filter((d) => !d.is_blackout && d.plays_on >= today);
  const off = new Set(days.filter((d) => d.is_blackout).flatMap((d) => [d.id, d.plays_on]));
  // Only for the nights: a game with a time but no game day (an imported one) is on its own date
  const dated = bracketRows.map((m) => ({ ...m, day_id: m.day_id ?? (m.starts_at && localDate.format(new Date(m.starts_at))) }));
  for (const n of playoffNights(dated, team.id, length, division ? divisions!.list.indexOf(division) : undefined).filter(
    (n) => !off.has(n.day) && (dayOf.get(n.day) ?? n.day) >= today,
  )) {
    const at = [...new Set(n.games.map((m) => courts.find((c) => c.id === m.court_id)?.venue_id ?? m.venue_id))];
    const venue = at.length === 1 ? venues.find((v) => v.id === at[0]) : undefined;
    games.push(
      placeholder(n.day, {
        startsAt: n.startsAt,
        minutes: n.minutes,
        // Gold and Silver on one night are just the playoffs
        label: n.brackets.length === 1 ? (bracketName.get(n.brackets[0]) ?? "Playoffs") : "Playoffs",
        place: venueLabel(venue) || null,
        venue: venue?.name ?? null,
        address: venue?.address ?? null,
      }),
    );
  }
  // A playoff night with no games on it yet is everyone's, until a playoff game has a team: who gets there can't be told then
  if (bracketRows.length && bracketRows.every((r) => !r.home_team_id && !r.away_team_id))
    for (const d of open.filter((d) => d.is_playoffs && !bracketRows.some((r) => r.day_id === d.id))) games.push(placeholder(d.id, {}));
  games.sort((a, b) => (a.date ?? LAST).localeCompare(b.date ?? LAST) || (a.startsAt ?? LAST).localeCompare(b.startsAt ?? LAST));

  // Ranked as the season page does: on regular-season games
  const table: StandingRow[] = standings(
    groups(divisions, teams)
      .find((g) => g.teams.some((t) => t.id === team.id))!
      .teams.map((t) => t.id),
    standingsMatches(countedMatches(asCounted(divisions, matches)), sport.ties),
    event?.tiebreakers ?? (league.tiebreakers as Tiebreaker[]),
    sport.scoring === "sets" ? "sets" : "wins",
  );

  // Until every game is played, playoffs included
  const streak = matches.some((r) => r.status === "scheduled")
    ? streakText(games.flatMap((g) => (g.exhibition ? [] : (g.result ?? []))))
    : null;

  return {
    org,
    league,
    season,
    streak,
    isPrivate: org.is_private || league.is_private || season.is_private,
    team: { id: team.id, name: team.name, color: team.color },
    // No place among teams that are only waiting for a division
    standing: (divisions && !division ? null : table.find((r) => r.team === team.id)) ?? null,
    teamsRanked: table.length,
    division: division?.name ?? null,
    roster: names
      .filter((p) => p.team_id === team.id)
      .map((p) => ({ name: publicName(p), captain: p.is_captain }))
      .sort((a, b) => Number(b.captain) - Number(a.captain) || a.name.localeCompare(b.name)),
    games,
  };
}
