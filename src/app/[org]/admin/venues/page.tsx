import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { loadVenues } from "./load";
import { setLeagueVenues } from "../leagues/[league]/actions";
import { LeagueVenues } from "../leagues/[league]/settings/league-venues";
import { VenuesEditor } from "./venues-editor";

export const metadata: Metadata = { title: "Venues" };

export default function VenuesPage({ params }: PageProps<"/[org]/admin/venues">) {
  return (
    <Suspense fallback={<Page title="Venues">Loading…</Page>}>
      <Venues params={params} />
    </Suspense>
  );
}

async function Venues({ params }: { params: PageProps<"/[org]/admin/venues">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgAdmin(found.id);
  const venues = await loadVenues(supabase, org.id);
  // One league: which venues its new seasons start with is picked here (there's no separate league page)
  const { data: main } = org.multiple_leagues
    ? { data: null }
    : await supabase.from("leagues").select("id").eq("org_id", org.id).eq("is_main", true).maybeSingle<{ id: string }>();
  const { data: picked } = main
    ? await supabase.from("league_venues").select("venue_id").eq("league_id", main.id).returns<{ venue_id: string }[]>()
    : { data: null };
  return (
    <Page title="Venues" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <p className="text-sm text-neutral-500">
        Parks and gyms you play at. Leagues pick the ones they use, and each season picks its courts and times. A park can have no courts.
      </p>
      <VenuesEditor orgId={org.id} initial={venues} />
      {main && venues.length > 0 && (
        <LeagueVenues
          save={setLeagueVenues.bind(null, main.id)}
          venues={venues}
          picked={(picked ?? []).map((p) => p.venue_id)}
          venuesHref={`/${org.slug}/admin/venues`}
          title="New seasons play at"
        />
      )}
    </Page>
  );
}
