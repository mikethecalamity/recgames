import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Card, Page } from "@/components/ui";
import { requireLeagueAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Admin" };

export default function LeagueDashboardPage({ params }: PageProps<"/[league]/admin">) {
  return (
    <Suspense fallback={<Page title="League">Loading…</Page>}>
      <LeagueDashboard params={params} />
    </Suspense>
  );
}

async function LeagueDashboard({ params }: { params: PageProps<"/[league]/admin">["params"] }) {
  const { league: slug } = await params;
  const { league, supabase, role } = await requireLeagueAdmin(slug);
  const { count: adminCount } = await supabase
    .from("league_admins")
    .select("user_id", { count: "exact", head: true })
    .eq("league_id", league.id);

  const { data: seasons } = await supabase
    .from("seasons")
    .select("slug, name, is_private")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(3)
    .returns<{ slug: string; name: string; is_private: boolean }[]>();

  return (
    <Page title={league.name} back={{ href: "/admin", label: "Your leagues" }}>
      <div className="-mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Link href={`/${league.slug}`} className="text-emerald-700 hover:underline dark:text-emerald-400">
          Public page
        </Link>
        {league.is_private && <span className="text-amber-700 dark:text-amber-400">Private: only admins can see this league</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Tile href={`/${league.slug}/admin/players`} title="Players">
          Everyone who plays in the league
        </Tile>
        <Tile href={`/${league.slug}/admin/settings`} title="Settings">
          Name, time zone, scorecards, tiebreakers and scoring
        </Tile>
        <Tile href={`/${league.slug}/admin/admins`} title="Admins">
          {adminCount ?? 1} admin{adminCount === 1 ? "" : "s"} · you&apos;re {role === "owner" ? "an owner" : "an admin"}
        </Tile>
      </div>
      <Card title="Seasons">
        {seasons?.length ? (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {seasons.map((s) => (
              <li key={s.slug} className="py-2 first:pt-0 last:pb-0">
                <Link href={`/${league.slug}/admin/seasons/${s.slug}`} className="flex items-center justify-between gap-3 font-medium">
                  <span className="truncate">{s.name}</span>
                  {s.is_private && <span className="text-xs text-amber-700 dark:text-amber-400">Private</span>}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">No seasons yet.</p>
        )}
        <div className="flex flex-wrap gap-4 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          <Link href={`/${league.slug}/admin/seasons#new`} className="hover:underline">
            New season
          </Link>
          <Link href={`/${league.slug}/admin/seasons`} className="hover:underline">
            All seasons
          </Link>
        </div>
      </Card>
    </Page>
  );
}

function Tile({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
    >
      <span className="text-lg font-semibold">{title}</span>
      <span className="mt-2 block text-sm text-neutral-500">{children}</span>
    </Link>
  );
}
