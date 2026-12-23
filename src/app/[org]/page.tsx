import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo, Watermark } from "@/components/logo";
import { RichText } from "@/components/rich-text";
import { SponsorStrip } from "@/components/sponsor-strip";
import { findLeague, loadOrg, runsOrg } from "@/lib/org-load";
import { loadSponsors } from "@/lib/sponsors";
import type { League } from "@/lib/types";
import { GoogleRefresh } from "./google-refresh";
import { ActiveSeasons, SeasonList } from "./season-view";

export async function generateMetadata({ params }: PageProps<"/[org]">): Promise<Metadata> {
  const { org } = await params;
  return { title: (await loadOrg(org)).org.name };
}

export default function OrgPage({ params }: PageProps<"/[org]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <OrgHome params={params} />
      </Suspense>
    </main>
  );
}

async function OrgHome({ params }: { params: PageProps<"/[org]">["params"] }) {
  const { org: slug } = await params;
  const { org, supabase } = await loadOrg(slug);
  // One league: this page is its home too
  const league = org.multiple_leagues ? null : ((await findLeague(slug))?.league ?? null);
  const isAdmin = await runsOrg(org.id);
  // "none" = typed or bookmarked. An admin who follows a link here (Public page, Home) still gets this page.
  if (isAdmin && (await headers()).get("sec-fetch-site") === "none") redirect(`/${org.slug}/admin`);
  const { data: leagues } = org.multiple_leagues
    ? await supabase.from("leagues").select("*").eq("org_id", org.id).eq("is_private", false).order("name").returns<League[]>()
    : { data: [] as League[] };
  const sponsors = await loadSponsors(supabase, org);

  return (
    <>
      <Watermark path={org.logo_path ?? null} />
      <header>
        {isAdmin && (
          <Link
            href={`/${slug}/admin`}
            className="float-right rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            Admin
          </Link>
        )}
        <div className="flex items-center gap-3">
          <Logo path={org.logo_path ?? null} />
          <h1 className="text-3xl font-extrabold tracking-tight">{org.name}</h1>
        </div>
      </header>
      {org.about?.trim() && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="min-w-0 flex-1 text-lg font-semibold">About {org.name}</h2>
            <GoogleRefresh orgId={org.id} pageId={null} source={org.about} />
          </div>
          <RichText source={org.about} />
        </section>
      )}
      {org.multiple_leagues ? <ActiveSeasons org={org} /> : league && <SeasonList org={org} league={league} />}
      {!!leagues?.length && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Leagues</h2>
          <ul className="space-y-2">
            {leagues.map((l) => (
              <li key={l.id}>
                <Link
                  href={`/${org.slug}/${l.slug}`}
                  className="block rounded-xl border border-neutral-200 p-4 font-semibold transition hover:border-emerald-500 dark:border-neutral-800"
                >
                  {l.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <SponsorStrip sponsors={sponsors} />
    </>
  );
}
