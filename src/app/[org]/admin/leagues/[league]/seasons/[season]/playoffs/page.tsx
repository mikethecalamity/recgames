import { venueLabel } from "@/lib/venue-label";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { bracketMatch, describeSource, gameName, type BracketRow, type Source } from "@/lib/games/brackets";
import { publicRefs } from "@/lib/public-refs";
import { fitPlayoffs, parsePlayoffs, playoffsOutdated, type PlayoffConfig } from "@/lib/games/playoffs";
import { sportOf } from "@/lib/games/sports";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { PlayoffsEditor } from "../../../playoffs-editor";
import { loadSeason } from "../../load";
import { saveSeasonPlayoffs } from "./actions";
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
      .select(
        "id, bracket_id, bracket_key, part, bracket_round, position, home_source, away_source, home_team_id, away_team_id, starts_at, court_id, if_necessary, format, sets, result_status",
      )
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
  const refs = await publicRefs(supabase, season.id);
  const teamName = new Map((teams ?? []).map((t) => [t.id, t.name]));
  const courtName = new Map(
    (courts ?? []).flatMap(({ court }) => (court ? [[court.id, venueLabel(court.venue, court.name)] as const] : [])),
  );
  const bracketName = new Map((brackets ?? []).map((b) => [b.key, b.name]));
  const all = (rows ?? []).map((r) => ({ row: r, match: bracketMatch(r) }));
  const everything = all.map((x) => x.match);
  const when = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZone: league.timezone,
        })
      : "No time yet";
  const side = (id: string | null, s: Source | null, bracket: string) =>
    id ? (teamName.get(id) ?? "Team") : s ? describeSource(s, everything, bracketName, bracket) : "To be set";

  const own = event?.playoffs != null;
  const leagueConfig = read(lg?.playoffs);
  const config = own ? read(event?.playoffs) : leagueConfig;
  const count = (teams ?? []).length;
  const fitted = count ? fitPlayoffs(config, count) : { config, skipped: [] };
  // An empty setup beside saved games is one that couldn't be read: updating from it would delete them
  const outdated =
    config.length > 0 && (rows ?? []).every((r) => r.result_status === "none") && playoffsOutdated(fitted.config, everything);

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
          {outdated && <UpdateBrackets save={saveSeasonPlayoffs.bind(null, season.id, own ? config : null)} />}
        </Card>
      )}
      <PlayoffsEditor
        initial={own ? config : []}
        own={own}
        leagueConfig={leagueConfig}
        template={season.is_template}
        teams={teams ?? []}
        teamCount={season.is_template ? league.team_count : (teams ?? []).length || 2}
        sport={{ scoring: sport.scoring, set: sport.set }}
        save={saveSeasonPlayoffs.bind(null, season.id)}
      />
      {(brackets ?? []).length > 0 && (
        <Card title="Playoff games">
          {(brackets ?? []).map((b) => {
            const games = all
              .filter((x) => x.row.bracket_id === b.id)
              .sort((x, y) => (x.row.starts_at ?? "").localeCompare(y.row.starts_at ?? "") || x.row.id.localeCompare(y.row.id));
            return (
              <div key={b.id} className="space-y-2">
                <h3 className="font-semibold">{b.name}</h3>
                <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                  {games.map(({ row, match }) => (
                    <li key={row.id} className="space-y-0.5 px-3 py-2 text-sm">
                      <p className="text-xs text-neutral-500">
                        {gameName(match, everything)}
                        {" · "}
                        {when(row.starts_at)}
                        {row.court_id && courtName.get(row.court_id) ? ` · ${courtName.get(row.court_id)}` : ""}
                      </p>
                      <p>
                        {side(row.home_team_id, row.home_source, match.bracket)} <span className="text-neutral-500">vs</span>{" "}
                        {side(row.away_team_id, row.away_source, match.bracket)}
                      </p>
                      {refs.has(row.id) && <p className="text-xs text-neutral-500">Ref: {refs.get(row.id)}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Card>
      )}
    </Page>
  );
}
