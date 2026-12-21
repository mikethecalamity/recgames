import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getSeason } from "../../../../season-view";
import { TeamView } from "../../../../team-view";

export const metadata: Metadata = { title: "Team" };

/** A team in a season of a league that isn't the organization's main one. */
export default function LeagueTeamPage({ params }: PageProps<"/[org]/[x]/[season]/teams/[team]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Team params={params} />
      </Suspense>
    </main>
  );
}

async function Team({ params }: { params: PageProps<"/[org]/[x]/[season]/teams/[team]">["params"] }) {
  const { org, x, season, team } = await params;
  const found = await getSeason(org, x, season);
  if (!found) notFound();
  if (found.league.is_main) redirect(`/${org}/${season}/teams/${encodeURIComponent(team)}`);
  return <TeamView seasonId={found.season.id} teamId={team} />;
}
