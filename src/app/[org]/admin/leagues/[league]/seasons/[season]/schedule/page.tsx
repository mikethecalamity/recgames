import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { sportOf } from "@/lib/games/sports";
import { leagueAdminPath } from "@/lib/organizations";
import { loadSeason } from "../../load";
import { saveSchedule, saveScheduleSettings, setTeamConflict } from "./actions";
import { ScheduleBuilder } from "./builder";
import { ExportCard } from "./export-card";
import { loadSchedule } from "./load";

export const metadata: Metadata = { title: "Schedule" };

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/schedule">["params"];

export default function SchedulePage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <Page wide title="Schedule">
          Loading…
        </Page>
      }
    >
      <Schedule params={params} />
    </Suspense>
  );
}

async function Schedule({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const data = await loadSchedule(supabase, league, season.id);
  const base = `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`;

  return (
    <Page wide title="Schedule" back={{ href: base, label: season.name }}>
      {data.games.length > 0 && !season.archived_at && (
        <Link href={`${base}/change-night`} className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Move or cancel a whole night →
        </Link>
      )}
      <ScheduleBuilder
        setup={data.setup}
        sport={sportOf(league.sport)}
        savedSettings={data.settings}
        savedGames={data.games}
        loadedVersion={data.version}
        links={{ teams: `${base}/teams`, venues: `${base}/venues`, settings: `${base}/settings` }}
        save={saveSchedule.bind(null, season.id)}
        saveSettings={saveScheduleSettings.bind(null, season.id)}
        conflicts={data.conflicts}
        fromPlayers={data.fromPlayers}
        saveConflict={"archived_at" in season && season.archived_at ? undefined : setTeamConflict.bind(null, season.id)}
      />
      <ExportCard base={base} />
    </Page>
  );
}
