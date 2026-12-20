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

  return (
    <Page title={league.name} back={{ href: "/admin", label: "Your leagues" }}>
      <div className="-mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Link href={`/${league.slug}`} className="text-emerald-700 hover:underline dark:text-emerald-400">
          Public page
        </Link>
        {league.is_private && <span className="text-amber-700 dark:text-amber-400">Private: only admins can see this league</span>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Tile href={`/${league.slug}/admin/settings`} title="Settings">
          Name, time zone, scorecards, tiebreakers and scoring
        </Tile>
        <Tile href={`/${league.slug}/admin/admins`} title="Admins">
          {adminCount ?? 1} admin{adminCount === 1 ? "" : "s"} · you&apos;re {role === "owner" ? "an owner" : "an admin"}
        </Tile>
      </div>
      <Card>
        <p className="font-semibold">Seasons, teams and schedules are next</p>
        <p className="text-sm text-neutral-500">They&apos;ll show up here as they&apos;re built.</p>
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
