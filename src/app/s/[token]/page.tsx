import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import { linkGames } from "@/lib/scores";
import { Contacts } from "./contacts";
import { Follow } from "./follow";
import { LinkFooter, LinkGames } from "./link-games";

const button =
  "block rounded-lg border border-neutral-300 py-3 text-center text-sm font-medium transition hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800";

/** No name or token in the title; never indexed; sends no referrer (next.config.ts also sets the headers). */
export const metadata: Metadata = { title: "Your games", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function LinkPage({ params }: PageProps<"/s/[token]">) {
  return (
    <main className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Games params={params} />
      </Suspense>
    </main>
  );
}

async function Games({ params }: { params: PageProps<"/s/[token]">["params"] }) {
  await connection(); // built for each request: never cached
  const { token } = await params;
  const data = await linkGames(token);
  return (
    <>
      {data?.follow && <Follow eventId={data.follow} />}
      <LinkGames token={data ? token : ""} data={data} />
      {data?.person.role === "ref" && (
        <Link prefetch={false} href={`/s/${token}/schedule`} className={button}>
          View schedule
        </Link>
      )}
      {data?.publicPage && (
        <Link prefetch={false} href={data.publicPage} className={button}>
          Public schedule
        </Link>
      )}
      {data?.person.role === "captain" && <Contacts token={token} />}
      {data && <LinkFooter until={data.until} />}
    </>
  );
}
