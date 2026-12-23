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
  const { data: event } = await supabase
    .from("events")
    .select("id, weekdays")
    .eq("season_id", season.id)
    .maybeSingle<{ id: string; weekdays: number[] }>();
  const [venues, own, ownCourts, slots, defaults] = await Promise.all([
    loadVenues(supabase, org.id),
    supabase
      .from("event_venues")
      .select("venue_id, weekday")
      .eq("event_id", event?.id ?? "")
      .order("sort_order")
      .returns<{ venue_id: string; weekday: number | null }[]>(),
    supabase
      .from("event_courts")
      .select("court_id, weekday")
      .eq("event_id", event?.id ?? "")
      .returns<{ court_id: string; weekday: number | null }[]>(),
    supabase
      .from("event_slots")
      .select("starts_at, label, weekday")
      .eq("event_id", event?.id ?? "")
      .order("sort_order")
      .order("starts_at")
      .returns<{ starts_at: string; label: string | null; weekday: number | null }[]>(),
    supabase.from("league_venues").select("venue_id").eq("league_id", league.id).order("sort_order").returns<{ venue_id: string }[]>(),
  ]);
  // Rows without a weekday are the season's; rows with one are that day's own
  const venuesOn = (d: number | null) => (own.data ?? []).filter((r) => r.weekday === d).map((r) => r.venue_id);
  const courtsOn = (d: number | null) => (ownCourts.data ?? []).filter((r) => r.weekday === d).map((r) => r.court_id);
  const slotsOn = (d: number | null) =>
    (slots.data ?? []).filter((r) => r.weekday === d).map((s) => ({ starts_at: s.starts_at.slice(0, 5), label: s.label ?? "" }));
  // A season with no venues of its own starts from the league's
  const leagueIds = (defaults.data ?? []).map((r) => r.venue_id);
  const fromLeague = !venuesOn(null).length && leagueIds.length > 0;
  const pickedVenues = fromLeague ? leagueIds : venuesOn(null);
  const pickedCourts = fromLeague
    ? venues.filter((v) => pickedVenues.includes(v.id)).flatMap((v) => v.courts.map((c) => c.id))
    : courtsOn(null);
  const gameDays = event?.weekdays ?? [];

  return (
    <Page title="Venues" back={{ href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name }}>
      <SeasonVenues
        seasonId={season.id}
        venues={venues}
        picked={pickedVenues}
        pickedCourts={pickedCourts}
        fromLeague={fromLeague}
        leagueVenues={leagueIds}
        slots={slotsOn(null)}
        // One game day needs nothing here: its times and places are the season's
        days={gameDays.length > 1 ? gameDays.map((d) => ({ weekday: d, venues: venuesOn(d), courts: courtsOn(d), slots: slotsOn(d) })) : []}
        venuesHref={`/${org.slug}/admin/venues`}
      />
    </Page>
  );
}
