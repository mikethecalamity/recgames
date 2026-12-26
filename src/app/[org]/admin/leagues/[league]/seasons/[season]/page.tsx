import { Icon } from "@/components/icon";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { publicSeasonPath } from "@/app/paths";
import { parsePlayoffs } from "@/lib/games/playoffs";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { missingContacts } from "@/lib/missing-contacts";
import { leagueAdminPath, leagueHome } from "@/lib/organizations";
import { ScorecardGaps } from "../../../../scorecard-gaps";
import { Tile } from "../../../../seasons-card";
import { SeasonPrivacyButton } from "../../../../privacy-buttons";
import { dateRange } from "../format";
import { ScoresTile } from "./scores/tile";
import { SendScorecardsNow } from "./send-now";
import { SeasonRefsTile } from "./refs/tile";
import { loadSeason } from "../load";
import type { Source } from "@/lib/games/brackets";
import { FillSeeds } from "./playoffs/fill-seeds";
import { DeleteSeasonButton } from "./season-controls";

interface PlayoffGame {
  bracket_id: string;
  home_source: Source | null;
  away_source: Source | null;
  home_team_id: string | null;
  away_team_id: string | null;
  result_status: string;
}

export const metadata: Metadata = { title: "Season" };

export default function SeasonPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]">) {
  return (
    <Suspense fallback={<Page title="Season">Loading…</Page>}>
      <Season params={params} />
    </Suspense>
  );
}

async function Season({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]">["params"] }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const base = `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`;
  const templates = `${leagueAdminPath(org.slug, league.slug)}/templates`;
  if (season.is_template)
    return (
      <Page
        title={season.name}
        back={{ href: templates, label: "Season templates" }}
        actions={<DeleteSeasonButton leagueId={league.id} seasonId={season.id} name={season.name} backTo={templates} template />}
      >
        <p className="-mt-4 text-sm text-neutral-500">
          A template: new seasons that start from it copy what&apos;s here. Only admins see it.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile href={`${base}/settings`} title="Settings" icon="settings">
            Name, game days, scorecards, standings and match format
          </Tile>
          <Tile href={`${base}/venues`} title="Venues" icon="venue">
            Where and when it plays
          </Tile>
          <Tile href={`${base}/playoffs`} title="Playoffs" icon="trophy">
            Brackets and seeds
          </Tile>
        </div>
      </Page>
    );

  const { data: event } = await supabase.from("events").select("id").eq("season_id", season.id).maybeSingle<{ id: string }>();
  const eid = event?.id ?? "";
  const [
    { count: teamCount },
    { count: venueCount },
    { count: courtCount },
    { count: slotCount },
    { data: days },
    { data: brackets },
    { data: playoffGames },
    missing,
  ] = await Promise.all([
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("season_id", season.id),
    supabase.from("event_venues").select("venue_id", { count: "exact", head: true }).eq("event_id", eid).is("weekday", null),
    supabase.from("event_courts").select("court_id", { count: "exact", head: true }).eq("event_id", eid).is("weekday", null),
    supabase.from("event_slots").select("id", { count: "exact", head: true }).eq("event_id", eid).is("weekday", null),
    supabase.from("event_days").select("is_blackout").eq("event_id", eid).eq("is_playoffs", false).returns<{ is_blackout: boolean }[]>(),
    supabase.from("brackets").select("id, name").eq("event_id", eid).order("sort_order").returns<{ id: string; name: string }[]>(),
    supabase
      .from("matches")
      .select("bracket_id, home_source, away_source, home_team_id, away_team_id, result_status")
      .eq("event_id", eid)
      .not("bracket_id", "is", null)
      .returns<PlayoffGame[]>(),
    missingContacts(supabase, season.id, org.contact_rule),
  ]);
  // A score locks its own bracket (the database refuses it too)
  const seedable = (brackets ?? []).flatMap((b) => {
    const games = (playoffGames ?? []).filter((m) => m.bracket_id === b.id);
    const seeds = games.flatMap((m) => [
      ...(m.home_source?.kind === "seed" ? [m.home_team_id] : []),
      ...(m.away_source?.kind === "seed" ? [m.away_team_id] : []),
    ]);
    return seeds.length && games.every((m) => m.result_status === "none") ? [{ ...b, filled: seeds.some(Boolean) }] : [];
  });
  const { data: pe } = await supabase.from("events").select("playoffs").eq("id", eid).maybeSingle<{ playoffs: unknown }>();
  const { data: pl } = pe?.playoffs
    ? { data: null }
    : await supabase.from("leagues").select("playoffs").eq("id", league.id).maybeSingle<{ playoffs: unknown }>();
  let playoffSummary = "Brackets, seeds and dates";
  try {
    const names = parsePlayoffs(pe?.playoffs ?? pl?.playoffs ?? []).map((b) => b.name);
    if (names.length) playoffSummary = names.join(" · ");
  } catch {}
  const { data: games, error: gamesError } = await supabase
    .from("matches")
    .select("day_id")
    .eq("event_id", eid)
    .is("bracket_id", null)
    .returns<{ day_id: string | null }[]>();
  const nights = (days ?? []).filter((d) => !d.is_blackout).length;
  const off = (days ?? []).length - nights;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const teamsSummary = plural(teamCount ?? 0, "team");

  return (
    <Page
      title={season.name}
      back={leagueHome(org, league)}
      actions={
        <Link
          href={publicSeasonPath(org.slug, league, season.slug)}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
        >
          View schedule
        </Link>
      }
    >
      {/* The button lines up under View schedule */}
      <div className="-mt-4 flex items-center justify-between gap-4 text-sm text-neutral-500">
        <span>{dateRange(season.starts_on, season.ends_on)}</span>
        <span className="shrink-0">
          <SeasonPrivacyButton seasonId={season.id} isPrivate={season.is_private} />
        </span>
      </div>
      <div className="-mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-neutral-500">
        {season.is_private && (
          <span className="w-full text-amber-700 dark:text-amber-400">Private: only league admins can see this season</span>
        )}
        <Link href={`${templates}?from=${season.id}`} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Save as template
        </Link>
        {league.has_refs !== false && !season.archived_at && <SendScorecardsNow leagueId={league.id} seasonId={season.id} />}
        <span className="ml-auto">
          <DeleteSeasonButton
            leagueId={league.id}
            seasonId={season.id}
            name={season.name}
            backTo={leagueHome(org, league).href}
            past={!!season.archived_at}
          />
        </span>
      </div>

      <ScorecardGaps supabase={supabase} org={org} seasonId={season.id} />

      <div className="grid gap-3 sm:grid-cols-2">
        <Tile href={`${base}/settings`} title="Settings" icon="settings">
          {nights ? `${plural(nights, "night")}${off ? `, ${off} off` : ""} · ` : ""}dates, match format, scores and tiebreakers
        </Tile>
        <Tile href={`${base}/venues`} title="Venues" icon="venue">
          {venueCount
            ? `${plural(venueCount, "venue")} · ${plural(courtCount ?? 0, "place")} to play · ${plural(slotCount ?? 0, "time slot")}`
            : "Where and when you play"}
        </Tile>
        <Tile href={`${base}/teams`} title="Teams" icon="people">
          {teamsSummary}
          {missing.length > 0 && (
            <span className="mt-1 block text-amber-700 dark:text-amber-400">
              <Icon name="warning" label="Warning" /> {missing.length === 1 ? "1 player needs" : `${missing.length} players need`} contact
              info
            </span>
          )}
        </Tile>
        {league.has_refs !== false && <SeasonRefsTile href={`${base}/refs`} supabase={supabase} eventId={eid} />}
        <Tile href={`${base}/schedule`} title="Schedule" icon="schedule">
          {gamesError
            ? "Couldn't load the schedule"
            : games?.length
              ? `${plural(games.length, "game")} · ${plural(new Set(games.map((g) => g.day_id)).size, "night")}`
              : "Not made yet"}
        </Tile>
        {!!games?.length && !season.archived_at && (
          <Tile href={`${base}/change-night`} title="Change a night" icon="rain">
            Move or cancel a night and tell the players
          </Tile>
        )}
        {!!teamCount && !season.archived_at && (
          <Tile href={`${base}/message`} title="Send a message" icon="mail">
            Email or text a team, or everyone
          </Tile>
        )}
        <ScoresTile href={`${base}/scores`} supabase={supabase} eventId={eid} />
        <Tile href={`${base}/playoffs`} title="Playoffs" icon="trophy">
          {playoffSummary}
        </Tile>
      </div>

      {seedable.length > 0 && !season.archived_at && (
        <Card title="Playoff seeds">
          <FillSeeds seasonId={season.id} brackets={seedable} />
        </Card>
      )}
    </Page>
  );
}
