import { venueLabel } from "@/lib/venue-label";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { dayLabel, scoreText } from "@/lib/games/link-page";
import { linkNights } from "@/lib/games/scorecard-send";
import { effectiveEntry, orderNights, refFor, setRulesFor } from "@/lib/games/scorecard";
import { sportOf } from "@/lib/games/sports";
import { normalizeName } from "@/lib/name-match";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { formatOf, scoreOf, todayIn, type MatchRow } from "@/lib/scores";
import { setRef } from "../../../refs/actions";
import { Chips } from "../../../refs/controls";
import { leagueRefs } from "../../../refs/load";
import { loadSeason } from "../../load";
import { seasonRefs } from "../refs/load";
import { DisputeButtons } from "./dispute-buttons";
import { ExhibitionSwitch } from "./exhibition-switch";
import { GameCard } from "./game-card";
import { LinkNights } from "./link-nights";
import { SendLog } from "./send-log";

export const metadata: Metadata = { title: "Scores" };

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/scores">["params"];

export default function ScoresPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Scores">Loading…</Page>}>
      <Scores params={params} />
    </Suspense>
  );
}

/** A failed read must never look like "nothing there". */
function must<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(`Couldn't load scores: ${error.message}`);
  return data as T;
}

interface Game extends MatchRow {
  round: number | null;
}
interface Spot {
  team_id: string;
  player_id: string;
  is_captain: boolean;
  players: { first_name: string; last_name: string; player_contacts: { email: string | null; phone: string | null } | null } | null;
}
interface Dispute {
  id: string;
  match_id: string;
  sets: { home: number; away: number }[] | null;
  forfeit_winner: "home" | "away" | null;
  name: string;
  note: string | null;
  player_id: string | null;
  created_at: string;
}

const nameOf = (s: Spot) => `${s.players?.first_name ?? ""} ${s.players?.last_name ?? ""}`.trim();

async function Scores({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const back = { href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name };
  const event = must<{ id: string; score_entry?: unknown } | null>(
    await supabase.from("events").select("*").eq("season_id", season.id).maybeSingle(),
  );
  const eid = event?.id ?? "00000000-0000-0000-0000-000000000000";
  const [games, teams, courts, disputes, spots, links] = await Promise.all([
    supabase
      .from("matches")
      .select("*, match_sets(set_number, home_points, away_points), event_days(plays_on)")
      .eq("event_id", eid)
      .not("home_team_id", "is", null)
      .not("away_team_id", "is", null)
      .order("starts_at")
      .order("court_id")
      .order("id")
      .limit(2000)
      .then((r) => must<Game[]>(r)),
    supabase
      .from("teams")
      .select("id, name")
      .eq("season_id", season.id)
      .order("name")
      .limit(1000)
      .then((r) => must<{ id: string; name: string }[]>(r)),
    supabase
      .from("courts")
      .select("id, name, venues!inner(org_id, name, nickname)")
      .eq("venues.org_id", org.id)
      .then((r) => must<{ id: string; name: string; venues: { name: string; nickname: string | null } }[]>(r as never)),
    supabase
      .from("score_disputes")
      .select("id, match_id, sets, forfeit_winner, name, note, player_id, created_at, matches!inner(event_id)")
      .eq("matches.event_id", eid)
      .eq("status", "open")
      .order("created_at")
      .then((r) => must<Dispute[]>(r)),
    supabase
      .from("team_players")
      .select("team_id, player_id, is_captain, players(first_name, last_name, player_contacts(email, phone))")
      .eq("season_id", season.id)
      .limit(5000)
      .then((r) => must<Spot[]>(r)),
    supabase
      .from("access_links")
      .select("id, player_id, plays_on")
      .eq("event_id", eid)
      .neq("kind", "ref")
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .limit(5000)
      .then((r) => must<{ id: string; player_id: string; plays_on: string }[]>(r)),
  ]);

  const [reffing, allRefs] = await Promise.all([seasonRefs(supabase, eid), leagueRefs(supabase, league.id, org.contact_rule)]);
  const refName = new Map(allRefs.map((r) => [r.id, r.active ? r.name : `${r.name} (inactive)`]));
  /** Who refs a game, and a tap to swap them for that game only */
  const refLine = (m: Game) => {
    const id = refFor({ id: m.id, dayId: m.day_id, courtId: m.court_id }, reffing.assignments);
    const name = id ? (refName.get(id) ?? "A ref") : "none";
    if (season.archived_at || !event) return id && <p className="text-xs text-neutral-500">Ref: {name}</p>;
    const own = reffing.assignments.find((a) => a.matchId === m.id);
    const value = own ? (own.officialId ?? "none") : "usual";
    return (
      <details>
        <summary className="cursor-pointer text-xs text-neutral-500">
          Ref: {name} · <span className="font-medium text-emerald-700 dark:text-emerald-400">Change ref</span>
        </summary>
        <div className="space-y-2 pt-2">
          <Chips
            label="Ref for this game"
            value={value}
            options={[
              { value: "usual", label: "Usual" },
              ...allRefs
                .filter((r) => (r.active && reffing.ids.includes(r.id)) || r.id === value)
                .map((r) => ({ value: r.id, label: refName.get(r.id)! })),
              { value: "none", label: "No ref" },
            ]}
            save={setRef.bind(null, league.id, event.id, { matchId: m.id })}
          />
          <p className="text-xs text-neutral-500">
            Only for this game.{entry.includes("refs") && " The scorecard goes to them."}{" "}
            <Link href={`${back.href}/refs`} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
              Add a sub or swap a whole night
            </Link>
          </p>
        </div>
      </details>
    );
  };
  const sport = sportOf(league.sport);
  const zone = league.timezone;
  const team = new Map(teams.map((t) => [t.id, t.name]));
  const court = new Map(courts.map((c) => [c.id, venueLabel(c.venues, c.name)]));
  const sides = (m: Game) => ({ home: team.get(m.home_team_id!) ?? "Team", away: team.get(m.away_team_id!) ?? "Team" });
  const dateOf = (m: Game) =>
    m.event_days?.plays_on ?? (m.starts_at ? new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(m.starts_at)) : null);
  const when = (m: Game) =>
    [
      m.bracket_id ? "Playoffs" : m.exhibition ? "Exhibition" : null,
      m.starts_at && new Date(m.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }),
      m.court_id && court.get(m.court_id),
    ]
      .filter(Boolean)
      .join(" · ");

  const byDate = new Map<string | null, Game[]>();
  for (const m of games) byDate.set(dateOf(m), [...(byDate.get(dateOf(m)) ?? []), m]);
  const unscored = (list: Game[]) =>
    list.filter((m) => m.result_status === "none" && m.status !== "cancelled" && m.status !== "postponed").length;
  const nights = orderNights(
    [...byDate].map(([date, list]) => ({ date, list, unscored: unscored(list) })),
    todayIn(zone),
  );

  const entry = effectiveEntry(league.score_entry, event?.score_entry);
  // Who may enter or check a score: captains when captains or players do, everyone when players do
  const linked = spots.filter((s) => entry.includes("players") || (s.is_captain && entry.includes("captains")));

  const playable = games.filter((m) => m.status !== "cancelled" && m.status !== "postponed");
  const teamNights = (id: string) => playable.flatMap((m) => (m.home_team_id === id || m.away_team_id === id ? (dateOf(m) ?? []) : []));
  const linkTeams = teams
    .map((t) => ({
      id: t.id,
      name: t.name,
      nights: teamNights(t.id),
      people: linked
        .filter((s) => s.team_id === t.id)
        .sort((a, b) => Number(b.is_captain) - Number(a.is_captain) || nameOf(a).localeCompare(nameOf(b)))
        .map((s) => ({
          playerId: s.player_id,
          name: nameOf(s),
          captain: s.is_captain,
          hasEmail: !!s.players?.player_contacts?.email,
        })),
    }))
    .filter((t) => t.people.length);
  const sendNights = linkNights(
    linkTeams.flatMap((t) => t.nights),
    todayIn(zone),
  );

  return (
    <Page title="Scores" back={back}>
      {season.archived_at && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          This season is archived. Unarchive it to change scores or mark an exhibition.
        </p>
      )}

      {process.env.NODE_ENV === "production" && !process.env.SITE_URL?.trim() && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Score emails aren&apos;t being sent: this site&apos;s address (SITE_URL) isn&apos;t set up.
        </p>
      )}

      {disputes.length > 0 && (
        <Card title={`Disputes (${disputes.length})`}>
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {disputes.map((d) => {
              const m = games.find((g) => g.id === d.match_id);
              if (!m) return null;
              const { home, away } = sides(m);
              const proposed = d.forfeit_winner
                ? { status: "forfeit" as const, sets: [], forfeit: d.forfeit_winner }
                : { status: "final" as const, sets: d.sets ?? [], forfeit: null };
              const who = spots.filter(
                (s) =>
                  (s.team_id === m.home_team_id || s.team_id === m.away_team_id) &&
                  (d.player_id ? s.player_id === d.player_id : normalizeName(nameOf(s)) === normalizeName(d.name)),
              );
              return (
                <li key={d.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <p className="font-medium">
                    {home} vs {away}
                    <span className="ml-2 text-xs font-normal text-neutral-500">{dayLabel(dateOf(m))}</span>
                  </p>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 text-sm">
                    <dt className="text-neutral-500">Now</dt>
                    <dd className="tabular-nums">{scoreText(scoreOf(m), home, away)}</dd>
                    <dt className="text-neutral-500">They say</dt>
                    <dd className="font-semibold tabular-nums">{scoreText(proposed, home, away)}</dd>
                    <dt className="text-neutral-500">Who</dt>
                    <dd className="break-words">{d.name}</dd>
                    {d.note && (
                      <>
                        <dt className="text-neutral-500">Note</dt>
                        <dd className="whitespace-pre-wrap break-words">{d.note}</dd>
                      </>
                    )}
                  </dl>
                  {who.map((s) => (
                    <p key={s.player_id} className="break-words text-xs text-neutral-500">
                      {nameOf(s)} ({team.get(s.team_id)}):{" "}
                      {[s.players?.player_contacts?.phone, s.players?.player_contacts?.email].filter(Boolean).join(" · ") ||
                        "no contact info"}
                    </p>
                  ))}
                  <DisputeButtons leagueId={league.id} disputeId={d.id} />
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {nights.length === 0 && (
        <Card>
          <p className="text-sm text-neutral-500">No games yet. They show up here once there&apos;s a schedule.</p>
        </Card>
      )}
      {nights.map((n, i) => (
        <details key={n.date ?? "none"} open={i === 0} className="rounded-xl border border-neutral-200 p-4 sm:p-6 dark:border-neutral-800">
          <summary className="cursor-pointer text-lg font-semibold">
            {dayLabel(n.date)}
            <span className="ml-2 text-sm font-normal text-neutral-500">
              {n.unscored ? `${n.unscored} of ${n.list.length} without a score` : `${n.list.length} game${n.list.length === 1 ? "" : "s"}`}
            </span>
          </summary>
          <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
            {n.list.map((m) => {
              const format = formatOf(league.sport, m);
              const saved = scoreOf(m);
              return (
                <GameCard
                  // A score changed elsewhere (an approved dispute, a new team) starts the card over
                  key={JSON.stringify([m.id, m.home_team_id, m.away_team_id, saved, m.result_status])}
                  leagueId={league.id}
                  matchId={m.id}
                  when={when(m)}
                  refLine={
                    <>
                      {refLine(m)}
                      {!m.bracket_id && !season.archived_at && <ExhibitionSwitch leagueId={league.id} matchId={m.id} on={!!m.exhibition} />}
                    </>
                  }
                  {...sides(m)}
                  format={format}
                  rules={setRulesFor(sport.key, format)}
                  setWord={sport.set.toLowerCase()}
                  saved={saved}
                  result={m.result_status}
                />
              );
            })}
          </ul>
        </details>
      ))}

      {!season.archived_at && sendNights.length > 0 && (
        <Card title="Score links">
          <p className="-mt-2 text-sm text-neutral-500">
            Each person&apos;s own page for that night&apos;s games, to enter and check scores. It stops working a few days after the night
            (see Settings).
          </p>
          <LinkNights
            leagueId={league.id}
            seasonId={season.id}
            nights={sendNights}
            teams={linkTeams}
            links={links.map((l) => ({ id: l.id, playerId: l.player_id, night: l.plays_on }))}
          />
        </Card>
      )}
      {event && <SendLog supabase={supabase} eventId={event.id} timeZone={zone} />}
    </Page>
  );
}
