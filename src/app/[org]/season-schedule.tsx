import Link from "next/link";
import type { ReactNode } from "react";
import { describeSource, roundName, type BracketMatch, type Source } from "@/lib/games/brackets";
import { publicRefs } from "@/lib/public-refs";
import { columnLabel, sportOf, standingsColumns } from "@/lib/games/sports";
import { standingsMatches, type PlayedMatch } from "@/lib/games/season-playoffs";
import { columnValue, standings, type StandingsMatch, type Tiebreaker } from "@/lib/games/standings";
import { ScrollRow } from "@/components/scroll-row";
import { disputableSeason, GameDispute } from "./game-dispute";
import { BracketDiagram, type DiagramGame, type DiagramSide } from "./bracket-diagram";
import { createClient } from "@/lib/supabase/server";
import { publicSetup } from "@/lib/games/public-setup";
import { ScheduleChecker } from "./admin/leagues/[league]/seasons/[season]/schedule/schedule-checker";
import { SeasonTabs } from "./season-tabs";
import type { League } from "@/lib/types";

interface MatchRow {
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
interface Team {
  id: string;
  name: string;
  division_id: string | null;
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
/** "RP Court 1": the venue's nickname (else its name) and the court; a court-less venue is just the nickname/name. */
const place = (v: Venue | null | undefined, court?: string) => [v?.nickname || v?.name, court].filter(Boolean).join(" ");

const STATUS: Partial<Record<MatchRow["status"], string>> = {
  forfeit: "Forfeit",
  postponed: "Postponed",
  cancelled: "Cancelled",
};
const PART: Record<BracketMatch["part"], number> = { winners: 0, losers: 1, final: 2 };

/** One table per division (teams without one last), each ranked as playoff seeds are: on the games among its own teams. */
function Standings({
  league,
  teams,
  divisions,
  matches,
  tiebreakers,
  columns,
  teamBase,
}: {
  league: League;
  teamBase: string;
  teams: Team[];
  divisions: { id: string; name: string }[];
  matches: StandingsMatch[];
  tiebreakers: Tiebreaker[] | null;
  columns: string[] | null;
}) {
  if (!teams.length) return null;
  const sport = sportOf(league.sport);
  const shown = standingsColumns(sport, columns, league.standings_columns);
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const groups = [
    ...divisions.map((d) => ({ key: d.id, name: d.name, teams: teams.filter((t) => t.division_id === d.id) })),
    {
      key: "none",
      name: divisions.length ? "No division" : "",
      teams: teams.filter((t) => !divisions.some((d) => d.id === t.division_id)),
    },
  ].filter((g) => g.teams.length);
  // Solid, so the columns scroll underneath the rank and name
  const stuck = "sticky bg-background";
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Standings</h2>
      {groups.map((g) => (
        <div key={g.key} className="space-y-2">
          {g.name && <h3 className="font-semibold">{g.name}</h3>}
          <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
            <table className="w-full text-sm whitespace-nowrap">
              <caption className="sr-only">{g.name ? `${g.name} standings` : "Standings"}</caption>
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
                  g.teams.map((t) => t.id),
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
        </div>
      ))}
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
  teamBase,
  children,
}: {
  teamBase: string;
  seasonId: string;
  league: League;
  teams: Team[];
  divisions: { id: string; name: string }[];
  children?: ReactNode;
}) {
  const supabase = await createClient();
  const disputable = await disputableSeason(seasonId);
  const { data: event } = await supabase
    .from("events")
    .select("*") // tolerates columns that haven't landed yet
    .eq("season_id", seasonId)
    .maybeSingle<{ id: string; tiebreakers: Tiebreaker[] | null; standings_columns?: string[] | null }>();
  const table = (matches: StandingsMatch[]) => (
    <Standings
      league={league}
      teams={teams}
      divisions={divisions}
      matches={matches}
      tiebreakers={event?.tiebreakers ?? null}
      columns={event?.standings_columns ?? null}
      teamBase={teamBase}
    />
  );
  const noGames = <p className="text-neutral-500">The schedule isn&apos;t out yet.</p>;
  if (!event) return <SeasonTabs schedule={noGames} standings={teams.length > 0 && table([])} teams={children} />;
  const [refs, { data: courts }, { data: days }, { data: matches }, { data: brackets }, { data: venues }] = await Promise.all([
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
  ]);

  const tz = league.timezone;
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const courtName = new Map((courts ?? []).flatMap(({ court }) => (court ? [[court.id, place(court.venue, court.name)] as const] : [])));
  const parkName = new Map((venues ?? []).flatMap(({ venue }) => (venue ? [[venue.id, place(venue)] as const] : [])));
  /** Where a game is: its court, else the park it names */
  const where = (g: MatchRow) => (g.court_id ? courtName.get(g.court_id) : parkName.get(g.venue_id ?? "")) ?? null;
  const bracketName = new Map((brackets ?? []).map((b) => [b.key, b.name]));
  const rows = matches ?? [];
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
  const bracketRows = rows.filter((r) => r.bracket_key && r.part && r.bracket_round && r.position);
  const everything = bracketRows.map(asMatch);
  const asMatchOf = new Map(bracketRows.map((r) => [r.id, asMatch(r)]));
  const roundsIn = (m: BracketMatch) =>
    Math.max(...everything.filter((x) => x.bracket === m.bracket && x.part === m.part).map((x) => x.round));
  const label = (r: MatchRow) => {
    const m = asMatchOf.get(r.id);
    return m ? `${bracketName.get(m.bracket) ?? "Playoffs"} · ${roundName(m, roundsIn(m))}` : null;
  };
  const side = (id: string | null, s: Source | null) =>
    id ? (teamName.get(id) ?? "Team") : s ? describeSource(s, everything, bracketName) : "To be set";
  const sideLink = (id: string | null, s: Source | null) =>
    id ? (
      <Link href={`${teamBase}/${id}`} className="hover:underline">
        {side(id, s)}
      </Link>
    ) : (
      side(id, s)
    );
  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }) : "Time to be set";
  const dayTitle = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const scoreOf = (r: MatchRow) => (r.status === "final" || r.status === "forfeit" ? `${r.home_sets}–${r.away_sets}` : null);
  const setScores = (r: MatchRow) =>
    [...r.match_sets]
      .sort((a, b) => a.set_number - b.set_number)
      .map((s) => `${s.home_points}–${s.away_points}`)
      .join(", ");

  /** One bracket's games for the drawing: numbered in play order; a line stands for "winner of" inside the bracket. */
  const diagram = (own: MatchRow[]): DiagramGame[] => {
    const sorted = [...own].sort(
      (a, c) =>
        (a.starts_at ?? "~").localeCompare(c.starts_at ?? "~") ||
        PART[a.part!] - PART[c.part!] ||
        a.bracket_round! - c.bracket_round! ||
        a.position! - c.position!,
    );
    const number = new Map(sorted.map((r, i) => [r.bracket_key!, i + 1]));
    // The bracket's winner: the last decided final (a second final when it was needed), else the last winners' round
    const finals = own.filter((r) => r.part === "final" && !r.bracket_key!.endsWith(":3RD"));
    const lastWinners = Math.max(0, ...own.filter((r) => r.part === "winners").map((r) => r.bracket_round!));
    const deciding = finals.length ? finals : own.filter((r) => r.part === "winners" && r.bracket_round === lastWinners);
    const champion =
      [...deciding].sort((a, c) => c.bracket_round! - a.bracket_round!).find((r) => r.winner_team_id)?.winner_team_id ?? null;
    return sorted.map((g) => {
      const sideOf = (s: "home" | "away"): DiagramSide => {
        const id = g[`${s}_team_id`];
        const src = g[`${s}_source`];
        const inside = src && (src.kind === "winner" || src.kind === "loser") && number.has(src.match) ? src : null;
        const played = g.status === "final" || g.status === "forfeit";
        return {
          label: id
            ? (teamName.get(id) ?? "Team")
            : inside
              ? `${inside.kind === "winner" ? "Winner" : "Loser"} of ${number.get(inside.match)}`
              : src
                ? describeSource(src, everything, bracketName)
                : "To be set",
          pending: !id,
          href: id ? `${teamBase}/${id}` : undefined,
          score: played ? g[`${s}_sets`] : null,
          won: !!id && g.winner_team_id === id,
          lost: played && !!id && !!g.winner_team_id && g.winner_team_id !== id,
          champion: !!id && id === champion,
          from: inside?.kind === "winner" ? inside.match : null,
        };
      };
      return {
        key: g.bracket_key!,
        part: g.part!,
        round: g.bracket_round!,
        number: number.get(g.bracket_key!)!,
        ifNecessary: g.if_necessary,
        when: g.starts_at
          ? `${new Date(g.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })}, ${time(g.starts_at)}`
          : null,
        court: where(g),
        home: sideOf("home"),
        away: sideOf("away"),
      };
    });
  };

  const nights = days ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const nextId = nights.find((d) => d.plays_on >= today)?.id;
  const byDay = Map.groupBy(
    rows.filter((r) => r.day_id),
    (r) => r.day_id!,
  );
  const hasGames = nights.some((d) => !d.is_blackout && byDay.get(d.id)?.length);
  // Regular season only: bracket games don't move the standings
  const played = rows.filter(
    (r) => !r.bracket_id && !r.bracket_key && (r.status === "final" || r.status === "forfeit") && r.home_team_id && r.away_team_id,
  ) as PlayedMatch[];
  const checked =
    hasGames &&
    publicSetup({
      teams,
      hasDivisions: divisions.length > 0,
      days: nights,
      matches: rows,
      courts: new Map(
        (courts ?? []).flatMap(({ court }) => (court ? [[court.id, { name: court.name, venue: place(court.venue) }] as const] : [])),
      ),
      parks: parkName,
      timeZone: tz,
    });

  const schedule = (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Schedule</h2>
        {hasGames && nextId && (
          <a href="#next-night" className="text-sm text-emerald-700 hover:underline dark:text-emerald-400">
            Jump to next night
          </a>
        )}
      </div>
      {!hasGames && noGames}
      {hasGames &&
        nights.map((d) => {
          const games = (byDay.get(d.id) ?? []).sort(
            (a, b) =>
              (a.starts_at ?? "").localeCompare(b.starts_at ?? "") ||
              (where(a) ?? "").localeCompare(where(b) ?? "", undefined, { numeric: true }),
          );
          if (!d.is_blackout && !games.length) return null;
          return (
            <div key={d.id} id={d.id === nextId ? "next-night" : undefined} className="scroll-mt-4 space-y-2">
              <h3 className="font-semibold">
                {dayTitle(d.plays_on)}
                {d.is_playoffs && <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">Playoffs</span>}
                {d.id === nextId && <span className="ml-2 text-xs font-normal text-emerald-700 dark:text-emerald-400">Next</span>}
              </h3>
              {d.is_blackout ? (
                <p className="rounded-xl border border-neutral-200 p-3 text-sm text-neutral-500 dark:border-neutral-800">
                  No games{d.note ? `: ${d.note}` : ""}
                </p>
              ) : (
                <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                  {games.map((g) => {
                    const score = scoreOf(g);
                    const sets = score ? setScores(g) : "";
                    const note = [label(g), g.if_necessary ? "If needed" : null, STATUS[g.status]].filter(Boolean).join(" · ");
                    return (
                      <li key={g.id} className="space-y-0.5 p-3">
                        <p className="text-xs text-neutral-500">
                          {time(g.starts_at)}
                          {where(g) ? ` · ${where(g)}` : ""}
                        </p>
                        <p className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0">
                            {sideLink(g.home_team_id, g.home_source)} <span className="text-neutral-500">vs</span>{" "}
                            {sideLink(g.away_team_id, g.away_source)}
                          </span>
                          {score && <span className="shrink-0 font-semibold tabular-nums">{score}</span>}
                        </p>
                        {(note || sets) && <p className="text-xs text-neutral-500">{[note, sets].filter(Boolean).join(" · ")}</p>}
                        {refs.has(g.id) && <p className="text-xs text-neutral-500">Ref: {refs.get(g.id)}</p>}
                        {disputable && (
                          <GameDispute
                            game={g}
                            home={side(g.home_team_id, g.home_source)}
                            away={side(g.away_team_id, g.away_source)}
                            sport={league.sport}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
    </section>
  );
  const playoffs = (brackets ?? []).length > 0 && (
    <section className="space-y-6">
      <h2 className="text-lg font-semibold">Brackets</h2>
      {(brackets ?? []).map((b) => {
        const own = bracketRows.filter((r) => r.bracket_key!.split(":")[0] === b.key);
        return (
          <div key={b.id} className="space-y-2">
            <h3 className="font-semibold">{b.name}</h3>
            {own.length === 0 ? (
              <p className="text-sm text-neutral-500">Not set yet.</p>
            ) : (
              <ScrollRow className="overflow-x-auto pb-2">
                <BracketDiagram games={diagram(own)} />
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
      standings={teams.length > 0 && table(standingsMatches(played, sportOf(league.sport).ties))}
      playoffs={playoffs}
      teams={children}
      checker={checked && checked.games.length > 0 && <ScheduleChecker setup={checked.setup} games={checked.games} />}
    />
  );
}
