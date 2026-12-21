import { redirect } from "next/navigation";
import { Suspense } from "react";
import { leagueAdminPath } from "@/lib/organizations";

/** Seasons live on the league's home now. */
export default function SeasonsPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons">) {
  return (
    <Suspense fallback={null}>
      <Redirect params={params} />
    </Suspense>
  );
}

async function Redirect({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons">["params"] }): Promise<null> {
  const { org, league } = await params;
  redirect(leagueAdminPath(org, league));
  return null;
}
