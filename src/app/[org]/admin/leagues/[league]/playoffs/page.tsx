import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { parsePlayoffs, type PlayoffConfig } from "@/lib/games/playoffs";
import { sportOf } from "@/lib/games/sports";
import { leagueAdminPath } from "@/lib/organizations";
import { savePlayoffs } from "../actions";
import { PlayoffsEditor } from "../playoffs-editor";
import { adminLeague } from "../../../admin-league";

export const metadata: Metadata = { title: "Playoffs" };

export default function LeaguePlayoffsPage({ params }: PageProps<"/[org]/admin/leagues/[league]/playoffs">) {
  return (
    <Suspense fallback={<Page title="Playoffs">Loading…</Page>}>
      <LeaguePlayoffs params={params} />
    </Suspense>
  );
}

async function LeaguePlayoffs({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/playoffs">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const { data } = await supabase
    .from("leagues")
    .select("playoffs, team_count")
    .eq("id", league.id)
    .maybeSingle<{ playoffs: unknown; team_count: number | null }>();
  let playoffs: PlayoffConfig = [];
  try {
    playoffs = parsePlayoffs(data?.playoffs ?? []);
  } catch {} // a stored setup that no longer parses starts over rather than breaking the page
  const sport = sportOf(league.sport);
  // A one-league organization's dashboard is the league's home
  const back = org.multiple_leagues
    ? { href: leagueAdminPath(org.slug, league.slug), label: league.name }
    : { href: `/${org.slug}/admin`, label: org.name };
  return (
    <Page title="Playoffs" back={back}>
      <p className="text-sm text-neutral-500">
        The league&apos;s playoff brackets. Each new season starts with them and picks its own dates.
      </p>
      <PlayoffsEditor
        initial={playoffs}
        teamCount={data?.team_count ?? null}
        sport={{ scoring: sport.scoring, set: sport.set }}
        save={savePlayoffs.bind(null, league.id)}
      />
    </Page>
  );
}
