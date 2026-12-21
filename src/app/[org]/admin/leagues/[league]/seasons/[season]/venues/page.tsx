import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { loadVenues } from "../../../../../venues/load";
import { loadSeason } from "../../load";
import { SeasonVenues } from "./season-venues";

export const metadata: Metadata = { title: "Season venues" };

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/venues">["params"];

export default function SeasonVenuesPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Venues">Loading…</Page>}>
      <Venues params={params} />
    </Suspense>
  );
}

async function Venues({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const { data: event } = await supabase.from("events").select("id").eq("season_id", season.id).maybeSingle<{ id: string }>();
  const [venues, own, ownCourts, slots, defaults] = await Promise.all([
    loadVenues(supabase, org.id),
    supabase
      .from("event_venues")
      .select("venue_id")
      .eq("event_id", event?.id ?? "")
      .order("sort_order")
      .returns<{ venue_id: string }[]>(),
    supabase
      .from("event_courts")
      .select("court_id")
      .eq("event_id", event?.id ?? "")
      .returns<{ court_id: string }[]>(),
    supabase
      .from("event_slots")
      .select("starts_at, label")
      .eq("event_id", event?.id ?? "")
      .order("sort_order")
      .order("starts_at")
      .returns<{ starts_at: string; label: string | null }[]>(),
    supabase.from("league_venues").select("venue_id").eq("league_id", league.id).order("sort_order").returns<{ venue_id: string }[]>(),
  ]);
  const ids = (rows: { venue_id: string }[] | null) => (rows ?? []).map((r) => r.venue_id);
  // A season with no venues of its own starts from the league's
  const fromLeague = !ids(own.data).length && ids(defaults.data).length > 0;
  const pickedVenues = fromLeague ? ids(defaults.data) : ids(own.data);
  const pickedCourts = fromLeague
    ? venues.filter((v) => pickedVenues.includes(v.id)).flatMap((v) => v.courts.map((c) => c.id))
    : (ownCourts.data ?? []).map((c) => c.court_id);

  return (
    <Page title="Venues" back={{ href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name }}>
      <SeasonVenues
        seasonId={season.id}
        venues={venues}
        picked={pickedVenues}
        pickedCourts={pickedCourts}
        fromLeague={fromLeague}
        slots={(slots.data ?? []).map((s) => ({ starts_at: s.starts_at.slice(0, 5), label: s.label ?? "" }))}
        venuesHref={`/${org.slug}/admin/venues`}
      />
    </Page>
  );
}
