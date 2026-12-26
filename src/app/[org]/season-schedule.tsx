import { cache } from "react";
import { byTimeThenVenue, venueLabel } from "@/lib/venue-label";
import Link from "next/link";
import type { ReactNode } from "react";
import { diagramGames } from "@/lib/games/diagram";
import { bracketMatch, champions, describeSource, gameName, openTo, secondFinal, type BracketRow, type Source } from "@/lib/games/brackets";
import { publicRefs } from "@/lib/public-refs";
import { getSignedIn } from "@/lib/auth";
import { formatOf, scoreOf, todayIn, type MatchRow as ScoredMatch } from "@/lib/scores";
import { setRulesFor, type ResultStatus } from "@/lib/games/scorecard";
import { columnLabel, sportOf, standingsColumns } from "@/lib/games/sports";
import { asCounted, divisionNames, groups, type Division, type Divisions } from "@/lib/games/divisions";
import { countedMatches, standingsMatches } from "@/lib/games/season-playoffs";
import { columnValue, standings, type StandingsMatch, type Tiebreaker } from "@/lib/games/standings";
import { isPast } from "@/lib/games/schedule-weeks";
import { matchMinutes } from "@/lib/games/team-schedule";
import { captainNames } from "@/lib/captain-names";
import { Trophy } from "@/components/trophy";
import { ScrollRow } from "@/components/scroll-row";
import { disputableSeason, GameDispute } from "./game-dispute";
import { BracketDiagram } from "./bracket-diagram";
import { createClient } from "@/lib/supabase/server";
import { publicSetup } from "@/lib/games/public-setup";
import { ScheduleChecker } from "./admin/leagues/[league]/seasons/[season]/schedule/schedule-checker";
import { ScheduleList, type ListGame, type ListSide } from "./schedule-list";
import { ScoreButton } from "./score-button";
import { SeasonTabs } from "./season-tabs";
import type { League } from "@/lib/types";

interface MatchRow extends BracketRow {
  id: string;
  day_id: string | null;
  court_id: string | null;
  /** A game at a park, which has no court */
  venue_id?: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  status: "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";
  home_sets: number;
  away_sets: number;
  winner_team_id: string | null;
  bracket_id: string | null;
  exhibition?: boolean;
  result_status: ResultStatus;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
}
interface Team {
  id: string;
  name: string;
  color?: string | null;
}
interface DayRow {
  id: string;
  plays_on: string;
  label: string | null;
  is_playoffs: boolean;
  is_blackout: boolean;
  note: string | null;
}

interface Venue {
  name: string;
  nickname: string | null;
}

/** Whether this visitor is the league's or its organization's admin. Only decides what's drawn: every save checks again. */
export const runsLeague = cache(async (leagueId: string, orgId: string) => {
  const user = await getSignedIn();
  if (!user) return false;
  const supabase = await createClient();
  const [{ data: admin }, { data: orgAdmin }] = await Promise.all([
    supabase.from("league_admins").select("role").eq("league_id", leagueId).eq("user_id", user.id).maybeSingle(),
    supabase.from("org_admins").select("role").eq("org_id", orgId).eq("user_id", user.id).maybeSingle(),
  ]);
  return !!(admin || orgAdmin);
});

/** The season's event. Asked for once per page, however many parts need it. */
export const seasonEvent = cache(async (seasonId: string) => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select("*") // tolerates columns that haven't landed yet
    .eq("season_id", seasonId)
    .maybeSingle<{
      id: string;
      tiebreakers: Tiebreaker[] | null;
      standings_columns?: string[] | null;
      show_captains?: boolean;
      playoffs?: unknown;
    }>();
  return data;
});

/** Whether to offer this visitor score buttons: an admin, on a season that isn't archived. */
export async function canScore(supabase: Awaited<ReturnType<typeof createClient>>, league: League, seasonId: string) {
  if (!(await runsLeague(league.id, league.org_id))) return false;
  const { data: season } = await supabase.from("seasons").select("*").eq("id", seasonId).maybeSingle<{ archived_at?: string | null }>();
  return !!season && !season.archived_at;
}

const msNow = () => Date.now();

/** Ranked as playoff seeds are. */
function Standings({
  title,
  league,
  teams,
  matches,
  tiebreakers,
  columns,
  teamBase,
  won = [],
}: {
  /** The division it's for */
  title?: string;
  league: League;
  /** The season's champion, once there is one */
  won?: string[];
  teamBase: string;
  teams: Team[];
  matches: StandingsMatch[];
  tiebreakers: Tiebreaker[] | null;
  columns: string[] | null;
}) {
  if (!teams.length) return null;
  const sport = sportOf(league.sport);
  const shown = standingsColumns(sport, columns, league.standings_columns);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  // Solid, so the columns scroll underneath the rank and name
  const stuck = "sticky bg-background";
  return (
    <section className="space-y-2">
      {title && <h3 className="font-semibold">{title}</h3>}
      <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
        <table className="w-full text-sm whitespace-nowrap">
          <caption className="sr-only">Standings{title && `, ${title}`}</caption>
          <thead className="text-xs text-neutral-500">
            <tr>
              <th scope="col" className={`${stuck} left-0 w-10 min-w-10 py-2 pl-3 text-left font-medium`}>
                <abbr title="Rank" className="no-underline">
                  #
                </abbr>
              </th>
              <th scope="col" className={`${stuck} left-10 px-2 py-2 text-left font-medium`}>
                Team
              </th>
              {shown.map((c) => {
                const { label, short } = columnLabel(c, sport);
                return (
                  <th key={c} scope="col" className="px-2 py-2 text-right font-medium last:pr-3">
                    <abbr title={label} className="no-underline">
                      {short}
                    </abbr>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 border-t border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {standings(
              teams.map((t) => t.id),
              matches,
              tiebreakers ?? (league.tiebreakers as Tiebreaker[]),
              sport.scoring === "sets" ? "sets" : "wins",
            ).map((r) => (
              <tr key={r.team}>
                <td className={`${stuck} left-0 py-2 pl-3 text-neutral-500 tabular-nums`}>{r.rank}</td>
                <th scope="row" className={`${stuck} left-10 max-w-40 truncate px-2 py-2 text-left font-medium`}>
                  <Link href={`${teamBase}/${r.team}`} className="hover:underline">
                    {teamName.get(r.team)}
                  </Link>
                  {won.includes(r.team) && <Trophy className="ml-1" />}
                </th>
                {shown.map((c) => (
                  <td key={c} className="px-2 py-2 text-right tabular-nums last:pr-3">
                    {columnValue(c, r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * The public season page's parts: standings, each night's games, the teams (`children`), the brackets and the schedule
 * checker, laid out by SeasonTabs. Plain reads through the
 * session client, so row-level security hides private seasons; no contact info is read.
 */
export async function SeasonSchedule({
  seasonId,
  league,
  teams,
  divisions,
  division,
  teamBase,
  gameBase,
  roster,
  children,
}: {
  /** "/sandbar/games": where each match's page is */
  gameBase: string;
  /** For the captains' names */
  roster: Parameters<typeof captainNames>[0];
  teamBase: string;
  seasonId: string;
  league: League;
  teams: Team[];
  divisions: Divisions | null;
  /** Only this one's standings and games; null for all */
  division: Division | null;
  children?: ReactNode;
}) {
  const supabase = await createClient();
  const [disputable, scoring, event] = await Promise.all([
    disputableSeason(seasonId),
    canScore(supabase, league, seasonId),
    seasonEvent(seasonId),
  ]);
  const captains = event?.show_captains ? captainNames(roster) : null;
  const table = (matches: StandingsMatch[], won?: string[]) => (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Standings</h2>
      {groups(divisions, teams)
        .filter((g) => !division || g.division?.id === division.id)
        .map((g) => (
          <Standings
            key={g.division?.id ?? "all"}
            title={divisions ? (g.division?.name ?? "No division yet") : undefined}
            league={league}
            teams={g.teams}
            matches={matches}
            tiebreakers={event?.tiebreakers ?? null}
            columns={event?.standings_columns ?? null}
            teamBase={teamBase}
            won={won}
          />
        ))}
    </section>
  );
  const noGames = <p className="text-neutral-500">The schedule isn&apos;t out yet.</p>;
  if (!event) return <SeasonTabs schedule={noGames} standings={teams.length > 0 && table([])} teams={children} />;
  const [refs, { data: courts }, { data: days }, { data: matches }, { data: brackets }, { data: venues }, { data: slots }] =
    await Promise.all([
      publicRefs(supabase, seasonId),
      supabase
        .from("event_courts")
        .select("court:courts(id, name, venue:venues(name, nickname))")
        .eq("event_id", event.id)
        .returns<{ court: { id: string; name: string; venue: Venue | null } | null }[]>(),
      supabase
        .from("event_days")
        .select("id, plays_on, label, is_playoffs, is_blackout, note")
        .eq("event_id", event.id)
        .order("plays_on")
        .order("is_playoffs")
        .returns<DayRow[]>(),
      supabase
        .from("matches")
        .select("*, match_sets(set_number, home_points, away_points)") // tolerates columns that haven't landed yet
        .eq("event_id", event.id)
        .limit(3000)
        .returns<MatchRow[]>(),
      supabase
        .from("brackets")
        .select("id, key, name")
        .eq("event_id", event.id)
        .order("sort_order")
        .returns<{ id: string; key: string; name: string }[]>(),
      supabase
        .from("event_venues")
        .select("venue:venues(id, name, nickname)")
        .eq("event_id", event.id)
        .returns<{ venue: (Venue & { id: string }) | null }[]>(),
      supabase
        .from("event_slots")
        .select("starts_at, weekday")
        .eq("event_id", event.id)
        .returns<{ starts_at: string; weekday: number | null }[]>(),
    ]);

  const tz = league.timezone;
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const courtName = new Map(
    (courts ?? []).flatMap(({ court }) => (court ? [[court.id, venueLabel(court.venue, court.name)] as const] : [])),
  );
  const parkName = new Map((venues ?? []).flatMap(({ venue }) => (venue ? [[venue.id, venueLabel(venue)] as const] : [])));
  /** Where a game is: its court, else the park it names */
  const where = (g: MatchRow) => (g.court_id ? courtName.get(g.court_id) : parkName.get(g.venue_id ?? "")) ?? null;
  const bracketName = new Map((brackets ?? []).map((b) => [b.key, b.name]));
  const rows = matches ?? [];
  const bracketRows = rows.filter((r) => r.bracket_key && r.part && r.bracket_round && r.position);
  const everything = bracketRows.map(bracketMatch);
  const asMatchOf = new Map(bracketRows.map((r) => [r.id, bracketMatch(r)]));
  const won = champions(
    everything,
    new Map(
      bracketRows
        .filter((r) => (r.status === "final" || r.status === "forfeit") && r.winner_team_id)
        .map((r) => [r.bracket_key!, { winner: r.winner_team_id!, homeWon: r.winner_team_id === r.home_team_id }]),
    ),
  );
  const divisionList = divisions?.list.map((d) => d.name);
  const at = division ? divisions!.list.indexOf(division) : -1;
  const cross = (r: MatchRow) => divisionNames(divisions, r.home_team_id, r.away_team_id);
  const label = (r: MatchRow) => {
    const m = asMatchOf.get(r.id);
    const name = m && gameName(m, everything);
    // Once it's on, it isn't "if needed" any more
    return m
      ? `${bracketName.get(m.bracket) ?? "Playoffs"} · ${secondFinal(r, bracketRows) === "yes" ? name!.replace(" (if needed)", "") : name}`
      : r.exhibition
        ? "Exhibition"
        : cross(r)
          ? "Cross-division"
          : null;
  };
  const side = (id: string | null, s: Source | null, g: MatchRow) =>
    id
      ? (teamName.get(id) ?? "Team")
      : s
        ? describeSource(s, everything, bracketName, g.bracket_key?.split(":")[0], divisionList)
        : "To be set";
  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }) : "Time to be set";
  const diagram = (own: MatchRow[], bracket: string) =>
    diagramGames(own, {
      team: (id) => teamName.get(id) ?? "Team",
      href: (id) => `${teamBase}/${id}`,
      source: (src) => describeSource(src, everything, bracketName, bracket, divisionList),
      when: (g) =>
        g.starts_at
          ? `${new Date(g.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })}, ${time(g.starts_at)}`
          : null,
      court: where,
    });

  // A second final that wasn't needed disappears
  const inDivision = (id: string | null) => !!id && !!division && divisions?.of.get(id) === division.id;
  const real = rows.filter(
    (r) =>
      secondFinal(r, bracketRows) !== "no" &&
      // A playoff game whose teams aren't known yet could be theirs
      (!division ||
        inDivision(r.home_team_id) ||
        inDivision(r.away_team_id) ||
        (!!asMatchOf.get(r.id) && !(r.home_team_id && r.away_team_id) && openTo(at, asMatchOf.get(r.id)!, everything))),
  );
  const nights = days ?? [];
  const today = todayIn(tz);
  const now = msNow();
  const playoffSettings = event.playoffs ?? (league as { playoffs?: unknown }).playoffs;
  const dateOf = new Map(nights.map((d) => [d.id, d.plays_on]));
  const byDay = Map.groupBy(
    real.filter((r) => r.day_id),
    (r) => r.day_id!,
  );
  const hasGames = nights.some((d) => !d.is_blackout && byDay.get(d.id)?.length);
  const played = countedMatches(asCounted(divisions, rows));
  const checked =
    hasGames &&
    publicSetup({
      teams,
      days: nights,
      matches: rows,
      courts: new Map((courts ?? []).flatMap(({ court }) => (court ? [[court.id, venueLabel(court.venue, court.name)] as const] : []))),
      parks: parkName,
      timeZone: tz,
    });

  const sport = sportOf(league.sport);
  const color = new Map(teams.map((t) => [t.id, t.color]));
  const sideOf = (id: string | null, source: Source | null, g: MatchRow, which: "home" | "away"): ListSide => ({
    name: side(id, source, g),
    href: id ? `${teamBase}/${id}` : undefined,
    color: id ? color.get(id) : null,
    division: cross(g)?.[which],
    captain: id ? captains?.get(id) : undefined,
  });
  const listGame = (g: MatchRow, dated: boolean): ListGame => {
    const sets = [...g.match_sets].sort((a, b) => a.set_number - b.set_number).map((s): [number, number] => [s.home_points, s.away_points]);
    const played = g.status === "final" || g.status === "forfeit";
    // A single-score sport shows its points, not "1–0" in sets
    const points = sport.scoring !== "sets" && g.status === "final" ? sets[0] : undefined;
    const home = side(g.home_team_id, g.home_source, g);
    const away = side(g.away_team_id, g.away_source, g);
    const canEnter = scoring && !!g.home_team_id && !!g.away_team_id;
    // When it should be on, by the clock: scores only come in at the end
    const from = g.starts_at ? Date.parse(g.starts_at) : null;
    const to = from && from + matchMinutes(slots ?? [], playoffSettings, g.bracket_key?.split(":")[0] ?? null, g.sets) * 60_000;
    const format = formatOf(league.sport, g);
    return {
      id: g.id,
      href: `${gameBase}/${g.id}`,
      status: g.status,
      time: dated || g.starts_at ? time(g.starts_at) : null,
      where: where(g),
      label: label(g),
      quiet: !g.bracket_id && !g.exhibition,
      waiting: secondFinal(g, bracketRows) === "maybe",
      live: g.status === "scheduled" && g.home_team_id && g.away_team_id && from && to ? { from, to } : null,
      past: isPast({ status: g.status, ends: to }, dateOf.get(g.day_id ?? "") ?? null, today, now),
      home: sideOf(g.home_team_id, g.home_source, g, "home"),
      away: sideOf(g.away_team_id, g.away_source, g, "away"),
      score: played ? (points ?? [g.home_sets, g.away_sets]) : null,
      winner: !played || !g.winner_team_id ? null : g.winner_team_id === g.home_team_id ? "home" : "away",
      sets: played && !points ? sets : [],
      refName: refs.get(g.id),
      actions: (canEnter || (disputable && played)) && (
        <>
          {disputable && <GameDispute game={g} home={home} away={away} sport={league.sport} />}
          {canEnter && (
            <ScoreButton
              // A score changed elsewhere starts the box over
              key={JSON.stringify([g.status, g.winner_team_id, sets, g.result_status, g.exhibition])}
              exhibition={g.bracket_id ? undefined : !!g.exhibition}
              scored={g.status !== "scheduled"}
              leagueId={league.id}
              matchId={g.id}
              // The time, court and ref are on the card above
              when=""
              home={home}
              away={away}
              format={format}
              rules={setRulesFor(sport.key, format)}
              setWord={sport.set.toLowerCase()}
              saved={scoreOf(g as unknown as ScoredMatch)}
              result={g.result_status}
            />
          )}
        </>
      ),
    };
  };
  const listNights = nights.flatMap((d) => {
    const games = (byDay.get(d.id) ?? []).sort(byTimeThenVenue(where));
    if (!d.is_blackout && !games.length) return [];
    // Skipped for the regular season, but the playoffs are on it
    if (d.is_blackout && nights.some((o) => o.plays_on === d.plays_on && !o.is_blackout)) return [];
    return [
      {
        id: d.id,
        date: d.plays_on,
        blackout: d.is_blackout,
        note: d.note,
        playoffs: d.is_playoffs,
        playing: games.flatMap((g) => [g.home_team_id, g.away_team_id].filter((x) => x !== null)),
        games: d.is_blackout ? [] : games.map((g) => listGame(g, true)),
      },
    ];
  });
  const bracketOrder = [...bracketName.keys()];
  const undated = real
    .filter((r) => asMatchOf.has(r.id) && !r.day_id)
    .sort((a, b) => {
      const [x, y] = [asMatchOf.get(a.id)!, asMatchOf.get(b.id)!];
      return (
        bracketOrder.indexOf(x.bracket) - bracketOrder.indexOf(y.bracket) ||
        ["winners", "losers", "final"].indexOf(x.part) - ["winners", "losers", "final"].indexOf(y.part) ||
        x.round - y.round ||
        x.position - y.position
      );
    })
    .map((g) => listGame(g, false));

  const schedule = (
    <section>
      {!hasGames && !undated.length ? (
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Schedule</h2>
          {noGames}
        </div>
      ) : (
        <ScheduleList
          nights={hasGames ? listNights : []}
          undated={undated}
          today={today}
          teams={teams.filter((t) => !division || inDivision(t.id)).map((t) => ({ id: t.id, name: t.name, href: `${teamBase}/${t.id}` }))}
        />
      )}
    </section>
  );
  // Another division's own brackets aren't this one's
  const shownBrackets = (brackets ?? []).filter((b) => {
    const own = everything.filter((m) => m.bracket === b.key);
    return !division || !own.length || own.some((m) => openTo(at, m, everything));
  });
  const playoffs = shownBrackets.length > 0 && (
    <section className="space-y-6">
      <h2 className="text-lg font-semibold">Brackets</h2>
      {shownBrackets.map((b) => {
        const own = bracketRows.filter((r) => r.bracket_key!.split(":")[0] === b.key);
        return (
          <div key={b.id} className="space-y-2">
            <h3 className="font-semibold">{b.name}</h3>
            {own.length === 0 ? (
              <p className="text-sm text-neutral-500">Not set yet.</p>
            ) : (
              <ScrollRow className="overflow-x-auto pb-2">
                <BracketDiagram games={diagram(own, b.key)} />
              </ScrollRow>
            )}
          </div>
        );
      })}
    </section>
  );

  return (
    <SeasonTabs
      schedule={schedule}
      standings={teams.length > 0 && table(standingsMatches(played, sportOf(league.sport).ties), won)}
      playoffs={playoffs}
      teams={children}
      checker={checked && checked.games.length > 0 && <ScheduleChecker setup={checked.setup} games={checked.games} />}
    />
  );
}
