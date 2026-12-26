import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { linkGames } from "@/lib/scores";
import { Follow } from "../follow";
import { LinkFooter, SeasonGames } from "../link-games";

export const metadata: Metadata = { title: "Score any game", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function LinkSchedulePage({ params }: PageProps<"/s/[token]/schedule">) {
  return (
    <main className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Schedule params={params} />
      </Suspense>
    </main>
  );
}

async function Schedule({ params }: { params: PageProps<"/s/[token]/schedule">["params"] }) {
  await connection(); // built for each request: never cached
  const { token } = await params;
  const data = await linkGames(token, true);
  return (
    <>
      {data?.follow && <Follow eventId={data.follow} />}
      <SeasonGames token={token} data={data} />
      {data && <LinkFooter until={data.until} />}
    </>
  );
}
