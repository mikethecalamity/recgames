import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { publicSeasonPath } from "@/app/paths";
import { getSeason } from "../../../season-view";
import { TeamView } from "../../../team-view";

export const metadata: Metadata = { title: "Team" };

/** A team in a season of the organization's only league. */
export default function TeamPage({ params }: PageProps<"/[org]/[x]/teams/[team]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Team params={params} />
      </Suspense>
    </main>
  );
}

async function Team({ params }: { params: PageProps<"/[org]/[x]/teams/[team]">["params"] }) {
  const { org, x, team } = await params;
  const found = await getSeason(org, undefined, x);
  if (!found) notFound();
  if (!found.league.is_main) redirect(`${publicSeasonPath(org, found.league, found.season.slug)}/teams/${encodeURIComponent(team)}`);
  return <TeamView seasonId={found.season.id} teamId={team} />;
}
