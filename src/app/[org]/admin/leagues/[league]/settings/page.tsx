import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { leagueAdminPath } from "@/lib/organizations";
import { adminLeague } from "../../../admin-league";
import { LeagueSettings } from "./league-settings";

export const metadata: Metadata = { title: "Settings" };

export default function LeagueSettingsPage({ params }: PageProps<"/[org]/admin/leagues/[league]/settings">) {
  return (
    <Suspense fallback={<Page title="Settings">Loading…</Page>}>
      <LeagueAdmin params={params} />
    </Suspense>
  );
}

async function LeagueAdmin({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/settings">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org } = await adminLeague(orgSlug, leagueSlug);
  return (
    <Page title="Settings" back={{ href: leagueAdminPath(org.slug, league.slug), label: league.name }}>
      <p className="text-sm text-neutral-500">These are the league&apos;s defaults. Each season starts with them and can change them.</p>
      <LeagueSettings league={league} />
    </Page>
  );
}
