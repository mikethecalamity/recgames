import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { leagueHome } from "@/lib/organizations";
import { adminLeague } from "../../../admin-league";
import { loadVenues } from "../../../venues/load";
import { setLeagueVenues } from "../actions";
import { LeagueVenues } from "../settings/league-venues";

export const metadata: Metadata = { title: "Venues" };

export default function LeagueVenuesPage({ params }: PageProps<"/[org]/admin/leagues/[league]/venues">) {
  return (
    <Suspense fallback={<Page title="Venues">Loading…</Page>}>
      <Venues params={params} />
    </Suspense>
  );
}

async function Venues({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/venues">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const [venues, { data: picked }] = await Promise.all([
    loadVenues(supabase, org.id),
    supabase.from("league_venues").select("venue_id").eq("league_id", league.id).order("sort_order").returns<{ venue_id: string }[]>(),
  ]);
  return (
    <Page title="Venues" back={leagueHome(org, league)}>
      <LeagueVenues
        save={setLeagueVenues.bind(null, league.id)}
        venues={venues}
        picked={(picked ?? []).map((p) => p.venue_id)}
        venuesHref={`/${org.slug}/admin/venues`}
      />
    </Page>
  );
}
