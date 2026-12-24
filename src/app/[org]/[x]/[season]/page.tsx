import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getSeason, SeasonView } from "../../season-view";

export async function generateMetadata({ params }: PageProps<"/[org]/[x]/[season]">): Promise<Metadata> {
  const { org, x, season } = await params;
  const found = await getSeason(org, x, season);
  return { title: found ? `${found.season.name} · ${found.league.name}` : season };
}

/** A season of a league that isn't the organization's main one. */
export default function LeagueSeasonPage({ params, searchParams }: PageProps<"/[org]/[x]/[season]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10 lg:has-[[data-wide]]:max-w-[1800px] lg:has-[[data-wide]]:px-6">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Season params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Season({ params, searchParams }: PageProps<"/[org]/[x]/[season]">) {
  const { org, x, season } = await params;
  const found = await getSeason(org, x, season);
  if (!found) notFound();
  if (found.league.is_main) redirect(`/${org}/${season}`); // main-league seasons live at /<org>/<season>
  return <SeasonView {...found} picked={(await searchParams).division} />;
}
