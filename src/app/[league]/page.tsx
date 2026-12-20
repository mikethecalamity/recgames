import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import type { League } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/[league]">): Promise<Metadata> {
  const { league: slug } = await params;
  const { data } = await (await createClient()).from("leagues").select("name").eq("slug", slug).maybeSingle<{ name: string }>();
  return { title: data?.name ?? slug };
}

export default function LeaguePage({ params }: PageProps<"/[league]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <LeagueHome params={params} />
      </Suspense>
    </main>
  );
}

async function LeagueHome({ params }: { params: PageProps<"/[league]">["params"] }) {
  const { league: slug } = await params;
  const supabase = await createClient();
  // Row-level security hides private leagues from everyone but their admins
  const { data: league } = await supabase.from("leagues").select("*").eq("slug", slug).maybeSingle<League>();
  if (!league) notFound();
  // Only a league's admins (and site admins) can read its admin rows
  const { count } = await supabase.from("league_admins").select("user_id", { count: "exact", head: true }).eq("league_id", league.id);
  const isAdmin = (count ?? 0) > 0;

  return (
    <header>
      {isAdmin && (
        <Link
          href={`/${league.slug}/admin`}
          className="float-right rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
        >
          Admin
        </Link>
      )}
      <h1 className="text-3xl font-extrabold tracking-tight">{league.name}</h1>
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
  );
}
