import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PrivacySettings } from "@/components/privacy-settings";
import { Card, Page } from "@/components/ui";
import { AddressForm } from "@/components/web-address";
import { leagueHome } from "@/lib/organizations";
import { textsBlocked } from "@/lib/scorecards";
import { adminLeague } from "../../../admin-league";
import { LogoCard, SponsorsCard } from "../../../brand/cards";
import { saveLeagueAddress, saveLeaguePrivacy } from "../actions";
import { LeagueSettings } from "./league-settings";

export const metadata: Metadata = { title: "League settings" };

export default function LeagueSettingsPage({ params }: PageProps<"/[org]/admin/leagues/[league]/settings">) {
  return (
    <Suspense fallback={<Page title="League settings">Loading…</Page>}>
      <LeagueAdmin params={params} />
    </Suspense>
  );
}

async function LeagueAdmin({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/settings">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org } = await adminLeague(orgSlug, leagueSlug);
  return (
    <Page title="League settings" back={leagueHome(org, league)}>
      <p className="text-sm text-neutral-500">
        These are the league&apos;s defaults. Each new season starts with them and can change them for that season.
      </p>
      {/* With one league, the organization's settings hold the logo and sponsors */}
      {org.multiple_leagues && <LogoCard level="league" id={league.id} logoPath={league.logo_path ?? null} inherited={org.logo_path} />}
      <LeagueSettings league={league} textsOff={await textsBlocked(org.contact_rule)} />
      <Card title="Address">
        {league.is_main ? (
          <p className="text-sm text-neutral-500">
            With one league, its address is the organization&apos;s: recgames.app/{org.slug}. Organization admins can change it in{" "}
            <Link href={`/${org.slug}/admin/settings`} className="text-emerald-700 hover:underline dark:text-emerald-400">
              Organization settings
            </Link>
            .
          </p>
        ) : (
          <AddressForm key={league.slug} action={saveLeagueAddress.bind(null, league.id)} base={`/${org.slug}`} slug={league.slug} />
        )}
      </Card>
      {org.multiple_leagues && <PrivacySettings action={saveLeaguePrivacy.bind(null, league.id)} values={league} org={org} />}
      {org.multiple_leagues && <SponsorsCard orgId={org.id} league={league} />}
    </Page>
  );
}
