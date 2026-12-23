import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { publicSeasonPath } from "@/app/paths";
import { exampleScheduleCsv, EXAMPLE_TEAMS_CSV } from "@/lib/games/schedule-import";
import { sportOf } from "@/lib/games/sports";
import { leagueAdminPath, leagueHome } from "@/lib/organizations";
import { seasonStarts } from "@/lib/season-source";
import { adminLeague } from "../../../../admin-league";
import { ImportSeason } from "./import-season";

export const metadata: Metadata = { title: "Import a season" };

type Props = PageProps<"/[org]/admin/leagues/[league]/seasons/import">;

export default function ImportSeasonPage({ params }: Props) {
  return (
    <Suspense fallback={<Page title="Import a season">Loading…</Page>}>
      <Import params={params} />
    </Suspense>
  );
}

async function Import({ params }: { params: Props["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const starts = await seasonStarts(supabase, league);
  const sport = sportOf(league.sport);
  return (
    <Page title="Import a season" back={leagueHome(org, league)} wide>
      <p className="mx-auto -mt-2 max-w-2xl text-sm text-neutral-500">
        Bring in a past season, or one that&apos;s half played: teams, schedule and scores. It starts private.
      </p>
      <ImportSeason
        leagueId={league.id}
        starts={starts}
        scoring={sport.scoring}
        playoffsHref={`${leagueAdminPath(org.slug, league.slug)}/playoffs`}
        addressBase={publicSeasonPath(org.slug, league, "")}
        scheduleExample={exampleScheduleCsv(sport.scoring)}
        teamsExample={EXAMPLE_TEAMS_CSV}
      />
    </Page>
  );
}
