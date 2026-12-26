import { Icon } from "@/components/icon";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { leagueAdminPath } from "@/lib/organizations";
import { publicLeaguePath } from "@/app/paths";
import { adminLeague } from "../../admin-league";
import { PlayersTile, settingsSummary } from "../../dashboard-tiles";
import { LeaguePrivacyButton } from "../../privacy-buttons";
import { ScorecardGaps } from "../../scorecard-gaps";
import { SeasonsCard, Tile } from "../../seasons-card";
import { LeagueRefsTile } from "./refs/tile";

export const metadata: Metadata = { title: "League" };

export default function LeagueDashboardPage({ params }: PageProps<"/[org]/admin/leagues/[league]">) {
  return (
    <Suspense fallback={<Page title="League">Loading…</Page>}>
      <LeagueDashboard params={params} />
    </Suspense>
  );
}

async function LeagueDashboard({ params }: { params: PageProps<"/[org]/admin/leagues/[league]">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase, role } = await adminLeague(orgSlug, leagueSlug);
  const { count: adminCount } = await supabase
    .from("league_admins")
    .select("user_id", { count: "exact", head: true })
    .eq("league_id", league.id);
  // League templates are the organization's: its own admins' (site admins count)
  const { count: orgAdmin } = await supabase.from("org_admins").select("user_id", { count: "exact", head: true }).eq("org_id", org.id);
  const base = leagueAdminPath(org.slug, league.slug);

  return (
    <Page
      title={league.name}
      back={{ href: `/${org.slug}/admin`, label: org.name }}
      // A single-league organization's privacy is the organization's: its button is on the organization home
      actions={
        org.multiple_leagues || !league.is_main || league.is_private ? (
          <LeaguePrivacyButton leagueId={league.id} isPrivate={league.is_private} />
        ) : undefined
      }
    >
      <div className="-mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Link href={publicLeaguePath(org.slug, league)} className="text-emerald-700 hover:underline dark:text-emerald-400">
          Public page
        </Link>
        {org.multiple_leagues && !!orgAdmin && (
          <Link
            href={`/${org.slug}/admin/league-templates?from=${league.id}`}
            className="text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Save as template
          </Link>
        )}
        {league.is_private && (
          <span className="text-amber-700 dark:text-amber-400">
            <Icon name="lock" /> Private: only admins can see this league
          </span>
        )}
      </div>
      <ScorecardGaps supabase={supabase} org={org} leagueId={league.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Tile href={`${base}/admins`} title="Admins" icon="admins">
          {adminCount ?? 1} admin{adminCount === 1 ? "" : "s"} · you&apos;re {role === "owner" ? "an owner" : "an admin"}
        </Tile>
        <Tile href={`${base}/settings`} title="League settings" icon="settings">
          {settingsSummary(league)}
        </Tile>
        <Tile href={`${base}/venues`} title="Venues" icon="venue">
          Where new seasons play
        </Tile>
        {league.has_refs !== false && <LeagueRefsTile href={`${base}/refs`} supabase={supabase} leagueId={league.id} />}
        <PlayersTile orgId={org.id} orgSlug={org.slug} supabase={supabase} />
        <Tile href={`${base}/playoffs`} title="Playoffs" icon="trophy">
          Brackets each season starts with
        </Tile>
        <Tile href={`${base}/templates`} title="Season templates" icon="template">
          Settings new seasons can start from
        </Tile>
        <Tile href={`/${org.slug}/admin/activity${org.multiple_leagues ? `?league=${league.slug}` : ""}`} title="Activity" icon="activity">
          What admins changed, and when
        </Tile>
      </div>
      <SeasonsCard org={org} league={league} />
    </Page>
  );
}
