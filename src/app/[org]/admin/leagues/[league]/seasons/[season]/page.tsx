import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { AutoSaveForm } from "@/components/form";
import { Field, Input } from "@/components/ui";
import { publicSeasonPath } from "@/app/paths";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { Tile } from "../../../../seasons-card";
import { SeasonPrivacyButton } from "../../../../privacy-buttons";
import { saveSeason } from "../actions";
import { dateRange } from "../format";
import { loadSeason } from "../load";
import { DeleteSeason } from "./season-controls";

export const metadata: Metadata = { title: "Season" };

export default function SeasonPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]">) {
  return (
    <Suspense fallback={<Page title="Season">Loading…</Page>}>
      <Season params={params} />
    </Suspense>
  );
}

async function Season({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]">["params"] }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const base = `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`;

  const [{ count: teamCount }, { count: divisionCount }] = await Promise.all([
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("season_id", season.id),
    supabase.from("divisions").select("id", { count: "exact", head: true }).eq("season_id", season.id),
  ]);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const teamsSummary = [plural(teamCount ?? 0, "team"), divisionCount ? plural(divisionCount, "division") : null]
    .filter(Boolean)
    .join(" · ");
  const link = "text-emerald-700 hover:underline dark:text-emerald-400";

  return (
    <Page title={season.name} back={{ href: leagueAdminPath(org.slug, league.slug), label: league.name }}>
      <div className="-mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-neutral-500">
        {dateRange(season.starts_on, season.ends_on) && <span>{dateRange(season.starts_on, season.ends_on)}</span>}
        <Link href={publicSeasonPath(org.slug, league, season.slug)} className={link}>
          View schedule
        </Link>
        <SeasonPrivacyButton seasonId={season.id} isPrivate={season.is_private} />
        {season.is_private && <span className="text-amber-700 dark:text-amber-400">Private: only league admins can see this season</span>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Tile title="Settings" soon>
          Dates, match format, scorecards and tiebreakers
        </Tile>
        <Tile title="Venues" soon>
          Where and when you play
        </Tile>
        <Tile href={`${base}/teams`} title="Teams">
          {teamsSummary}
        </Tile>
        <Tile title="Playoffs" soon>
          Brackets, seeds and dates
        </Tile>
      </div>

      {/* Until the Settings tile has a page */}
      <details className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <summary className="cursor-pointer text-sm font-medium">Edit name and dates</summary>
        <div className="mt-4">
          <AutoSaveForm action={saveSeason.bind(null, league.id, season.id)}>
            <Field label="Name">
              <Input name="name" defaultValue={season.name} required autoComplete="off" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts">
                <Input name="starts_on" type="date" defaultValue={season.starts_on ?? ""} />
              </Field>
              <Field label="Ends">
                <Input name="ends_on" type="date" defaultValue={season.ends_on ?? ""} />
              </Field>
            </div>
          </AutoSaveForm>
        </div>
      </details>

      <section className="space-y-3 rounded-xl border border-red-200 p-4 sm:p-6 dark:border-red-900">
        <h2 className="text-lg font-semibold text-red-700 dark:text-red-400">Delete season</h2>
        <DeleteSeason leagueId={league.id} seasonId={season.id} name={season.name} />
      </section>
    </Page>
  );
}
