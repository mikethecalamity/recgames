import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/logo";
import { SponsorStrip } from "@/components/sponsor-strip";
import { findLeague, loadOrg } from "@/lib/org-load";
import { loadSponsors, logoPathFor } from "@/lib/sponsors";
import { createClient } from "@/lib/supabase/server";
import { getSeason, SeasonList, SeasonView } from "../season-view";

/** The main league's season x; with multiple leagues, otherwise league x's home. */
async function resolve(orgSlug: string, x: string) {
  const season = await getSeason(orgSlug, undefined, x);
  const { org } = await loadOrg(orgSlug);
  const league = org.multiple_leagues ? (await findLeague(orgSlug, x))?.league : undefined;
  // A season's old address gives way to a league that has it now
  if (season && !(season.season.slug !== x && league?.slug === x && !league.is_main)) return { kind: "season" as const, ...season };
  if (!league) notFound();
  if (league.is_main) redirect(`/${org.slug}`); // the main league lives at the organization's own address
  return { kind: "league" as const, org, league };
}

export async function generateMetadata({ params }: PageProps<"/[org]/[x]">): Promise<Metadata> {
  const { org, x } = await params;
  const r = await resolve(org, x);
  return { title: r.kind === "season" ? `${r.season.name} · ${r.org.name}` : `${r.league.name} · ${r.org.name}` };
}

export default function OrgChildPage({ params }: PageProps<"/[org]/[x]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10 lg:has-[[data-wide]]:max-w-[1800px] lg:has-[[data-wide]]:px-6">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Child params={params} />
      </Suspense>
    </main>
  );
}

async function Child({ params }: { params: PageProps<"/[org]/[x]">["params"] }) {
  const { org: orgSlug, x } = await params;
  const r = await resolve(orgSlug, x);
  if (r.kind === "season") return <SeasonView org={r.org} league={r.league} season={r.season} />;
  const { org, league } = r;
  const sponsors = await loadSponsors(await createClient(), org, league.id);
  return (
    <>
      <header>
        <Link href={`/${org.slug}`} className="text-sm text-neutral-500 hover:underline">
          ← {org.name}
        </Link>
        <div className="flex items-center gap-3">
          <Logo path={logoPathFor(org, league)} />
          <h1 className="text-3xl font-extrabold tracking-tight">{league.name}</h1>
        </div>
        {league.homepage_url && (
          <a
            href={league.homepage_url}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-emerald-700 hover:underline dark:text-emerald-400"
          >
            League homepage ↗
          </a>
        )}
      </header>
      <SeasonList org={org} league={league} />
      <SponsorStrip sponsors={sponsors} />
    </>
  );
}
