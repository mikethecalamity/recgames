import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { loadSeason } from "../../load";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import teams" };

export default function ImportPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/import">) {
  return (
    <Suspense fallback={<Page title="Import teams">Loading…</Page>}>
      <Import params={params} />
    </Suspense>
  );
}

async function Import({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/import">["params"] }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  return (
    <Page title="Import teams" back={{ href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}/teams`, label: "Teams" }}>
      <ImportForm leagueId={league.id} seasonId={season.id} />
    </Page>
  );
}
