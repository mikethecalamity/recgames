import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { dayLabel } from "@/lib/games/link-page";
import { refWarnings } from "@/lib/games/refs";
import { refFor } from "@/lib/games/scorecard";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { todayIn } from "@/lib/scores";
import { addSeasonRef, copyRefs, removeSeasonRef, setRef, type RefTarget } from "../../../refs/actions";
import { AddRef } from "../../../refs/add-ref";
import { ActionButton, Chips } from "../../../refs/controls";
import { leagueRefs, must } from "../../../refs/load";
import { loadSeason } from "../../load";
import { LinkRow } from "../scores/link-row";
import { seasonRefs } from "./load";
import { UsualRefs } from "./usual-refs";

export const metadata: Metadata = { title: "Referees" };

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/refs">["params"];

export default function SeasonRefsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Referees">Loading…</Page>}>
      <Refs params={params} />
    </Suspense>
  );
}

interface Game {
  id: string;
  day_id: string;
  court_id: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
}

async function Refs({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const back = { href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name };
  const event = must<{ id: string } | null>(await supabase.from("events").select("id").eq("season_id", season.id).maybeSingle());
  if (!event) throw new Error("Couldn't load refs: the season has no event");
  const eid = event.id;
  const zone = league.timezone;

  const [data, all, days, teams, spots, links, others] = await Promise.all([
    seasonRefs(supabase, eid),
    leagueRefs(supabase, league.id, org.contact_rule),
    supabase
      .from("event_days")
      .select("id, plays_on")
      .eq("event_id", eid)
      .eq("is_blackout", false)
      .gte("plays_on", todayIn(zone))
      .order("plays_on")
      .then((r) => must<{ id: string; plays_on: string }[]>(r)),
    supabase
      .from("teams")
      .select("id, name")
      .eq("season_id", season.id)
      .then((r) => must<{ id: string; name: string }[]>(r)),
    supabase
      .from("team_players")
      .select("team_id, player_id")
      .eq("season_id", season.id)
      .limit(5000)
      .then((r) => must<{ team_id: string; player_id: string }[]>(r)),
    supabase
      .from("access_links")
      .select("id, official_id")
      .eq("event_id", eid)
      .eq("kind", "ref")
      .is("revoked_at", null)
      .then((r) => must<{ id: string; official_id: string }[]>(r)),
    supabase
      .from("event_officials")
      .select("event_id, events!inner(league_id, seasons(name, starts_on))")
      .eq("events.league_id", league.id)
      .neq("event_id", eid)
      .then((r) => must<{ event_id: string; events: { seasons: { name: string; starts_on: string | null } | null } }[]>(r)),
  ]);
  const [games, courts] = await Promise.all([
    supabase
      .from("matches")
      .select("id, day_id, court_id, starts_at, home_team_id, away_team_id")
      .in(
        "day_id",
        days.map((d) => d.id),
      )
      .not("status", "in", "(cancelled,postponed)")
      .order("starts_at")
      .order("court_id")
      .order("id")
      .limit(2000)
      .then((r) => must<Game[]>(r)),
    supabase
      .from("courts")
      .select("id, name, venues(name, nickname)")
      .in("id", data.courtIds)
      .then((r) => must<{ id: string; name: string; venues: { name: string; nickname: string | null } | null }[]>(r)),
  ]);

  const courtName = new Map(courts.map((c) => [c.id, [c.venues?.nickname || c.venues?.name, c.name].filter(Boolean).join(" ")]));
  const seasonCourts = [...courtName].sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
  const byId = new Map(all.map((r) => [r.id, r]));
  const mine = all.filter((r) => data.ids.includes(r.id));
  const nameOf = (id: string) => byId.get(id)?.name ?? "A ref";
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const teamOfPlayer = new Map(spots.map((s) => [s.player_id, s.team_id]));
  const teamOf = new Map(mine.flatMap((r) => (teamOfPlayer.has(r.playerId) ? [[r.id, teamOfPlayer.get(r.playerId)!] as const] : [])));
  const linkOf = new Map(links.map((l) => [l.official_id, l.id]));
  const reffed = games.map((g) => ({
    ...g,
    startsAt: g.starts_at,
    teamIds: [g.home_team_id, g.away_team_id],
    ref: refFor({ id: g.id, dayId: g.day_id, courtId: g.court_id }, data.assignments),
  }));
  const warnings = refWarnings(reffed, teamOf, nameOf);

  // The last season with refs before this one, else the latest
  const earlier = others
    .flatMap((o) => (o.events.seasons ? [{ id: o.event_id, ...o.events.seasons }] : []))
    .sort((a, b) => (b.starts_on ?? "").localeCompare(a.starts_on ?? ""));
  const from = earlier.find((s) => !season.starts_on || (s.starts_on ?? "") <= season.starts_on) ?? earlier[0];

  const choices = [...mine.map((r) => ({ value: r.id, label: r.name })), { value: "none", label: "No ref" }];
  const swapChoices = [{ value: "usual", label: "Usual" }, ...choices];
  const save = (target: RefTarget) => setRef.bind(null, league.id, eid, target);
  /** The rule saved for exactly this target, "" when there's none */
  const ruleAt = (t: RefTarget) => {
    const a = data.assignments.find(
      (x) => (x.dayId ?? undefined) === t.dayId && (x.courtId ?? undefined) === t.courtId && (x.matchId ?? undefined) === t.matchId,
    );
    return a ? (a.officialId ?? "none") : "";
  };
  const everyRule = ruleAt({});
  const noCourtRules = seasonCourts.every(([id]) => !ruleAt({ courtId: id }));

  const swap = (label: string, target: RefTarget) => (
    <div className="space-y-1">
      <p className="text-xs text-neutral-500">{label}</p>
      <Chips label={label} options={swapChoices} value={ruleAt(target) || "usual"} save={save(target)} />
    </div>
  );

  return (
    <Page title="Referees" back={back}>
      {season.archived_at && (
        <p className="text-sm text-amber-700 dark:text-amber-400">This season is archived. Unarchive it to change its refs.</p>
      )}

      <Card title={`This season's refs (${mine.length})`}>
        {mine.length === 0 && <p className="text-sm text-neutral-500">No refs yet.</p>}
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {mine.map((r) => (
            <li key={r.id} className="py-1">
              <ul>
                {season.archived_at ? (
                  <li className="py-1.5 text-sm">{r.name}</li>
                ) : (
                  <LinkRow
                    leagueId={league.id}
                    seasonId={season.id}
                    officialId={r.id}
                    name={r.name}
                    linkId={linkOf.get(r.id) ?? null}
                    hasEmail={r.hasEmail}
                  />
                )}
              </ul>
              <div className="flex flex-wrap items-center gap-x-2">
                {r.needs && (
                  <Link
                    href={`/${org.slug}/admin/players/${r.playerId}`}
                    className="text-xs text-amber-700 hover:underline dark:text-amber-400"
                  >
                    {r.needs}
                  </Link>
                )}
                {!season.archived_at && (
                  <span className="ml-auto">
                    <ActionButton
                      action={removeSeasonRef.bind(null, league.id, eid, r.id)}
                      ask={`Remove ${r.name} from this season? Their upcoming games lose them and their score link stops working.`}
                      className="text-red-600 dark:text-red-400"
                    >
                      Remove
                    </ActionButton>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
        {!season.archived_at && (
          <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
            <div className="flex flex-wrap items-center gap-2">
              {all
                .filter((r) => r.active && !data.ids.includes(r.id))
                .map((r) => (
                  <ActionButton key={r.id} action={addSeasonRef.bind(null, league.id, eid, r.id)}>
                    {`+ ${r.name}`}
                  </ActionButton>
                ))}
            </div>
            <AddRef leagueId={league.id} eventId={eid} />
            {from && (
              <div className="flex flex-wrap items-center">
                <ActionButton action={copyRefs.bind(null, league.id, eid, from.id)}>{`Copy from ${from.name}`}</ActionButton>
              </div>
            )}
          </div>
        )}
      </Card>

      {!season.archived_at && mine.length > 0 && (
        <Card title="Usual ref">
          <UsualRefs
            options={choices}
            every={{
              label: "Every game",
              value: everyRule || (noCourtRules ? "none" : seasonCourts.length === 1 ? ruleAt({ courtId: seasonCourts[0][0] }) : ""),
              save: save({}),
            }}
            courts={seasonCourts.map(([id, name]) => ({
              id,
              label: name,
              value: ruleAt({ courtId: id }) || everyRule || "none",
              save: save({ courtId: id }),
            }))}
          />
        </Card>
      )}

      {!season.archived_at && (
        <Card title="Upcoming nights">
          {days.length === 0 && <p className="text-sm text-neutral-500">No nights coming up.</p>}
          {days.map((d, i) => {
            const night = reffed.filter((g) => g.day_id === d.id);
            const gaps = night.filter((g) => !g.ref).length;
            const warned = night.filter((g) => warnings.has(g.id)).length;
            const courtsTonight = seasonCourts.filter(([id]) => night.some((g) => g.court_id === id));
            return (
              <details
                key={d.id}
                open={i === 0}
                className="border-t border-neutral-200 pt-3 first:border-0 first:pt-0 dark:border-neutral-800"
              >
                <summary className="cursor-pointer font-medium">
                  {dayLabel(d.plays_on)}
                  {gaps > 0 && <span className="ml-2 text-sm font-normal text-amber-700 dark:text-amber-400">{gaps} without a ref</span>}
                  {warned > 0 && <span className="ml-2 text-sm font-normal text-amber-700 dark:text-amber-400">⚠ {warned}</span>}
                </summary>
                <div className="space-y-3 pt-3">
                  {mine.length > 0 && swap("Swap for the whole night", { dayId: d.id })}
                  {mine.length > 0 &&
                    courtsTonight.length > 1 &&
                    courtsTonight.map(([id, name]) => <div key={id}>{swap(`Swap on ${name}`, { dayId: d.id, courtId: id })}</div>)}
                  <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {night.map((g) => (
                      <li key={g.id} className="py-2">
                        <details>
                          <summary className="cursor-pointer text-sm">
                            {[
                              g.starts_at &&
                                new Date(g.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }),
                              g.court_id && courtName.get(g.court_id),
                              `${teamName.get(g.home_team_id ?? "") ?? "TBD"} vs ${teamName.get(g.away_team_id ?? "") ?? "TBD"}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            <span className={`ml-2 font-medium ${g.ref ? "" : "text-amber-700 dark:text-amber-400"}`}>
                              {g.ref ? nameOf(g.ref) : "No ref"}
                            </span>
                          </summary>
                          {mine.length > 0 && <div className="pt-2">{swap("Swap this game", { matchId: g.id })}</div>}
                        </details>
                        {warnings.get(g.id)?.map((w) => (
                          <p key={w} className="text-xs text-amber-700 dark:text-amber-400">
                            ⚠ {w}
                          </p>
                        ))}
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            );
          })}
        </Card>
      )}
    </Page>
  );
}
