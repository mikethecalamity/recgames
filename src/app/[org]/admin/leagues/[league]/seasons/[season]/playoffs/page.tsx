import { byTimeThenVenue, venueLabel } from "@/lib/venue-label";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { bracketMatch, describeSource, gameName, type BracketRow, type Source } from "@/lib/games/brackets";
import { publicRefs } from "@/lib/public-refs";
import {
  doubleBooked,
  isCombined,
  outOfOrder,
  parsePlayoffs,
  playoffsOutdated,
  seasonBrackets,
  separate,
  type PlayoffConfig,
} from "@/lib/games/playoffs";
import { loadDivisions } from "@/lib/divisions";
import { divisionSizes } from "@/lib/games/divisions";
import { nightOf } from "@/lib/games/scorecard-send";
import { placedMatches, tooEarly } from "@/lib/games/season-playoffs";
import { sportOf } from "@/lib/games/sports";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { PlayoffsEditor } from "../../../playoffs-editor";
import { loadSeason } from "../../load";
import { saveSeasonPlayoffs } from "./actions";
import { loadRegularEnd } from "./regular-end";
import { PlayoffGames, type PlayoffGame } from "./playoff-games";
import { UpdateBrackets } from "./update-brackets";

export const metadata: Metadata = { title: "Playoffs" };

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/playoffs">["params"];

export default function PlayoffsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Playoffs">Loading…</Page>}>
      <Playoffs params={params} />
    </Suspense>
  );
}

const read = (json: unknown): PlayoffConfig => {
  try {
    return parsePlayoffs(json ?? []);
  } catch {
    return [];
  }
};

interface Row extends BracketRow {
  id: string;
  bracket_id: string;
  bracket_key: string;
  home_team_id: string | null;
  away_team_id: string | null;
  starts_at: string | null;
  court_id: string | null;
  result_status: string;
  status: string;
  moved?: boolean;
}

async function Playoffs({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const sport = sportOf(league.sport);
  const { data: event } = await supabase
    .from("events")
    .select("id, playoffs")
    .eq("season_id", season.id)
    .maybeSingle<{ id: string; playoffs: unknown }>();
  const [{ data: lg }, { data: teams }, { data: brackets }, { data: rows }, { data: courts }] = await Promise.all([
    supabase.from("leagues").select("playoffs").eq("id", league.id).maybeSingle<{ playoffs: unknown }>(),
    supabase
      .from("teams")
      .select("id, name")
      .eq("season_id", season.id)
      .order("name")
      .limit(1000)
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from("brackets")
      .select("id, key, name, sort_order")
      .eq("event_id", event?.id ?? "")
      .order("sort_order")
      .returns<{ id: string; key: string; name: string }[]>(),
    supabase
      .from("matches")
      .select("*")
      .eq("event_id", event?.id ?? "")
      .not("bracket_id", "is", null)
      .limit(2000)
      .returns<Row[]>(),
    supabase
      .from("event_courts")
      .select("court:courts(id, name, venue:venues(name, nickname))")
      .eq("event_id", event?.id ?? "")
      .returns<{ court: { id: string; name: string; venue: { name: string; nickname: string | null } | null } | null }[]>(),
  ]);
  const [divisions, refs, end] = await Promise.all([
    loadDivisions(supabase, season),
    publicRefs(supabase, season.id),
    // The save checks it too
    event && !season.is_template ? loadRegularEnd(supabase, event.id, league.timezone).catch(() => null) : null,
  ]);
  const sizes = divisionSizes(divisions);
  const teamName = new Map((teams ?? []).map((t) => [t.id, t.name]));
  const courtName = new Map(
    (courts ?? []).flatMap(({ court }) => (court ? [[court.id, venueLabel(court.venue, court.name)] as const] : [])),
  );
  const bracketName = new Map((brackets ?? []).map((b) => [b.key, b.name]));
  const all = (rows ?? []).map((r) => ({ row: r, match: bracketMatch(r) }));
  const everything = all.map((x) => x.match);
  const side = (id: string | null, s: Source | null, bracket: string) =>
    id
      ? (teamName.get(id) ?? "Team")
      : s
        ? describeSource(
            s,
            everything,
            bracketName,
            bracket,
            sizes?.map((d) => d.name),
          )
        : "To be set";

  const own = event?.playoffs != null;
  const leagueConfig = read(lg?.playoffs);
  const saved = own ? read(event?.playoffs) : leagueConfig;
  // Divisions turned off since: one overall list of seeds again
  const config = sizes || !isCombined(saved) ? saved : separate(saved);
  const count = (teams ?? []).length;
  let fitted: ReturnType<typeof seasonBrackets> = { config, skipped: [] };
  try {
    fitted = seasonBrackets(config, count, sizes);
  } catch {} // the editor says what's wrong when it's saved
  // An empty setup beside saved games is one that couldn't be read: updating from it would delete them
  const outdated =
    config.length > 0 && (rows ?? []).every((r) => r.result_status === "none") && playoffsOutdated(fitted.config, everything);

  const placed = placedMatches(rows ?? [], fitted.config, bracketName);
  const clashes = [...tooEarly(placed, end, league.timezone), ...outOfOrder(placed), ...doubleBooked(placed)];
  const inOrder = byTimeThenVenue((r: Row) => courtName.get(r.court_id ?? ""));
  const games = all
    .sort((x, y) => inOrder(x.row, y.row) || x.row.bracket_key.localeCompare(y.row.bracket_key))
    .map(
      ({ row, match }): PlayoffGame => ({
        id: row.id,
        name: `${bracketName.get(match.bracket) ?? "Playoffs"} · ${gameName(match, everything)}`,
        home: side(row.home_team_id, row.home_source, match.bracket),
        away: side(row.away_team_id, row.away_source, match.bracket),
        ref: refs.get(row.id) ?? null,
        date: nightOf(null, row.starts_at, league.timezone) ?? "",
        time: row.starts_at
          ? new Date(row.starts_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: league.timezone })
          : "",
        // One taken off the season since shows as none
        court: row.court_id && courtName.has(row.court_id) ? row.court_id : "",
        minutes: placed.find((p) => p.key === row.bracket_key)!.minutes,
        moved: !!row.moved,
        done: row.result_status !== "none" ? "Scored" : ["scheduled", "postponed"].includes(row.status) ? null : "Off",
        warnings: clashes.filter((c) => c.key === row.bracket_key).map((c) => c.text),
      }),
    );

  return (
    <Page title="Playoffs" back={{ href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name }}>
      {(fitted.skipped.length > 0 || outdated) && (
        <Card title={`This season has ${count} team${count === 1 ? "" : "s"}`}>
          {fitted.skipped.length > 0 && (
            <p className="text-sm">
              Skipped, because fewer than two teams would be in {fitted.skipped.length === 1 ? "it" : "them"}:{" "}
              <span className="font-medium">{fitted.skipped.join(", ")}</span>.
            </p>
          )}
          {outdated && <UpdateBrackets divisions={!!sizes} save={saveSeasonPlayoffs.bind(null, season.id, own ? config : null)} />}
        </Card>
      )}
      <PlayoffsEditor
        end={end}
        initial={own ? config : []}
        own={own}
        leagueConfig={leagueConfig}
        template={season.is_template}
        teams={teams ?? []}
        divisions={sizes}
        teamCount={season.is_template ? league.team_count : (teams ?? []).length || 2}
        sport={{ scoring: sport.scoring, set: sport.set }}
        save={saveSeasonPlayoffs.bind(null, season.id)}
      />
      {games.length > 0 && (
        <PlayoffGames
          end={end}
          seasonId={season.id}
          games={games}
          courts={[...courtName].map(([id, name]) => ({ id, name }))}
          canEdit={!season.archived_at}
        />
      )}
    </Page>
  );
}
