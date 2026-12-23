import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { HideWhilePending } from "@/components/undo-later";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import type { League } from "@/lib/types";
import { DeleteLeagueButton } from "./delete-league";
import { contactSummary, PlayersTile, settingsSummary } from "./dashboard-tiles";
import { LeagueRefsTile } from "./leagues/[league]/refs/tile";
import { OrgPrivacyButton } from "./privacy-buttons";
import { ScorecardGaps } from "./scorecard-gaps";
import { SeasonsCard, Tile } from "./seasons-card";

export const metadata: Metadata = { title: "Admin" };

export default function OrgDashboardPage({ params, searchParams }: PageProps<"/[org]/admin">) {
  return (
    <Suspense fallback={<Page title="Organization">Loading…</Page>}>
      <OrgDashboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function OrgDashboard({
  params,
  searchParams,
}: {
  params: PageProps<"/[org]/admin">["params"];
  searchParams: PageProps<"/[org]/admin">["searchParams"];
}) {
  const { org: slug } = await params;
  const { past } = await searchParams;
  const { org: found } = await loadOrg(slug);
  const { user, org, supabase, role, orgAdmin } = await requireOrgStaff(found.id);
  const { data } = await supabase
    .from("leagues")
    .select("*")
    .eq("org_id", org.id)
    .order("is_main", { ascending: false })
    .order("name")
    .returns<League[]>();
  const leagues = data ?? [];
  const { data: venueRows } = await supabase
    .from("venues")
    .select("id, courts(id)")
    .eq("org_id", org.id)
    .returns<{ id: string; courts: { id: string }[] }[]>();
  const venues = venueRows ?? [];
  const courtCount = venues.reduce((n, v) => n + v.courts.length, 0);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const main = leagues.find((l) => l.is_main) ?? leagues[0];
  const base = `/${org.slug}/admin`;

  return (
    <Page
      title={org.name}
      back={{ href: "/admin", label: "Your organizations" }}
      actions={orgAdmin ? <OrgPrivacyButton orgId={org.id} isPrivate={org.is_private} /> : undefined}
    >
      <div className="-mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Link href={`/${org.slug}`} className="text-emerald-700 hover:underline dark:text-emerald-400">
          Public page
        </Link>
        {org.is_private && <span className="text-amber-700 dark:text-amber-400">🔒 Private: only admins can see this organization</span>}
      </div>
      <ScorecardGaps supabase={supabase} org={org} onlyUserId={orgAdmin ? undefined : user.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        {/* Settings and the organization's admin list are for organization admins */}
        {orgAdmin && (
          <>
            <Tile href={`${base}/admins`} title="Admins" icon="🔑">
              You&apos;re {role === "owner" ? "an owner" : "an admin"}
            </Tile>
            <Tile href={`${base}/settings`} title="Organization settings" icon="⚙️">
              {org.multiple_leagues ? "Multiple leagues · " : ""}
              {contactSummary(org.contact_rule)}
            </Tile>
            <Tile href={`${base}/pages`} title="Pages" icon="📄">
              About your organization, rules, past champions
            </Tile>
          </>
        )}
        {/* One league: this dashboard is its home too. With more, each league's own dashboard has these. */}
        {!org.multiple_leagues && main && (
          <Tile href={`${leagueAdminPath(org.slug, main.slug)}/settings`} title="League settings" icon="🛠️">
            {settingsSummary(main)}
          </Tile>
        )}
        <Tile href={`${base}/venues`} title="Venues" icon="📍">
          {venues.length
            ? `${plural(venues.length, "venue")} · ${plural(courtCount, "place")} to play`
            : "Parks and gyms, their addresses and places to play"}
        </Tile>
        {!org.multiple_leagues && main && (
          <LeagueRefsTile href={`${leagueAdminPath(org.slug, main.slug)}/refs`} supabase={supabase} leagueId={main.id} />
        )}
        <PlayersTile orgId={org.id} orgSlug={org.slug} supabase={supabase} />
        {/* One league: this dashboard is its home, so its playoffs are here too */}
        {!org.multiple_leagues && main && (
          <Tile href={`${leagueAdminPath(org.slug, main.slug)}/playoffs`} title="Playoffs" icon="🏆">
            Brackets each season starts with
          </Tile>
        )}
        {!org.multiple_leagues && main && (
          <Tile href={`${leagueAdminPath(org.slug, main.slug)}/templates`} title="Season templates" icon="📋">
            Settings new seasons can start from
          </Tile>
        )}
        {org.multiple_leagues && orgAdmin && (
          <Tile href={`${base}/league-templates`} title="League templates" icon="📋">
            Settings new leagues can start from
          </Tile>
        )}
        {!org.multiple_leagues && (
          <Tile href={`${base}/activity`} title="Activity" icon="📈">
            What admins changed, and when
          </Tile>
        )}
      </div>
      {org.multiple_leagues ? (
        <section className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
          <h2 className="text-lg font-semibold">Leagues</h2>
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {leagues.map((l) => (
              <HideWhilePending key={l.id} id={l.id}>
                <li className="flex items-center gap-2 py-2 first:pt-0 last:pb-0">
                  <Link
                    href={leagueAdminPath(org.slug, l.slug)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 font-medium"
                  >
                    <span className="truncate">{l.name}</span>
                    {l.is_private && <span className="shrink-0 text-xs text-neutral-500">Private</span>}
                  </Link>
                  {orgAdmin && leagues.length > 1 && <DeleteLeagueButton orgId={org.id} leagueId={l.id} name={l.name} />}
                </li>
              </HideWhilePending>
            ))}
          </ul>
          <Link
            href={`${base}/leagues#new`}
            className="inline-block text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            New league
          </Link>
        </section>
      ) : (
        main && <SeasonsCard org={org} league={main} past={Number(past) || 1} />
      )}
    </Page>
  );
}
