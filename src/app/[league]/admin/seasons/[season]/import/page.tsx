import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { loadSeason } from "../../load";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import teams" };

export default function ImportPage({ params }: PageProps<"/[league]/admin/seasons/[season]/import">) {
  return (
    <Suspense fallback={<Page title="Import teams">Loading…</Page>}>
      <Import params={params} />
    </Suspense>
  );
}

async function Import({ params }: { params: PageProps<"/[league]/admin/seasons/[season]/import">["params"] }) {
  const { league: slug, season: seasonSlug } = await params;
  const { league, season } = await loadSeason(slug, seasonSlug);
  return (
    <Page title="Import teams" back={{ href: `/${league.slug}/admin/seasons/${season.slug}`, label: season.name }}>
      <ImportForm slug={league.slug} seasonId={season.id} />
    </Page>
  );
}
