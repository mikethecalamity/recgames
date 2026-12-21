import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { leagueAdminPath } from "@/lib/organizations";
import { adminLeague } from "../../../admin-league";
import { loadVenues } from "../../../venues/load";
import { LeagueSettings } from "./league-settings";
import { LeagueVenues } from "./league-venues";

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
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const [venues, { data: picked }] = await Promise.all([
    loadVenues(supabase, org.id),
    supabase.from("league_venues").select("venue_id").eq("league_id", league.id).order("sort_order").returns<{ venue_id: string }[]>(),
  ]);
  return (
    <Page title="Settings" back={{ href: leagueAdminPath(org.slug, league.slug), label: league.name }}>
      <p className="text-sm text-neutral-500">These are the league&apos;s defaults. Each season starts with them and can change them.</p>
      <LeagueSettings league={league} />
      <LeagueVenues
        leagueId={league.id}
        venues={venues}
        picked={(picked ?? []).map((p) => p.venue_id)}
        venuesHref={`/${org.slug}/admin/venues`}
      />
    </Page>
  );
}
