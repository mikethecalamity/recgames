import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { parsePlayoffs, type PlayoffConfig } from "@/lib/games/playoffs";
import { sportOf } from "@/lib/games/sports";
import { leagueAdminPath } from "@/lib/organizations";
import { savePlayoffs } from "../actions";
import { PlayoffsEditor } from "../playoffs-editor";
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
  const [venues, { data: picked }, { data: pl }] = await Promise.all([
    loadVenues(supabase, org.id),
    supabase.from("league_venues").select("venue_id").eq("league_id", league.id).order("sort_order").returns<{ venue_id: string }[]>(),
    supabase.from("leagues").select("playoffs").eq("id", league.id).maybeSingle<{ playoffs: unknown }>(),
  ]);
  let playoffs: PlayoffConfig = [];
  try {
    playoffs = parsePlayoffs(pl?.playoffs ?? []);
  } catch {}
  const sport = sportOf(league.sport);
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
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Playoffs</h2>
        <PlayoffsEditor
          initial={playoffs}
          teamCount={16}
          sport={{ scoring: sport.scoring, set: sport.set }}
          save={savePlayoffs.bind(null, league.id)}
        />
      </section>
    </Page>
  );
}
