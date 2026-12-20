import Link from "next/link";
import { Suspense } from "react";
import { Beta } from "@/components/beta";
import { Wordmark } from "@/components/wordmark";
import { SITE_TAGLINE } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";

export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-8 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-4xl font-extrabold tracking-tight">
          <Wordmark />
          <Beta />
        </h1>
        <p className="text-neutral-500">{SITE_TAGLINE}.</p>
      </header>

      <section className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <h2 className="text-lg font-semibold">Find your organization</h2>
        <form className="flex flex-wrap gap-2">
          <input
            name="q"
            type="search"
            required
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Name or address"
            aria-label="Organization name or address"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
          />
          <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
            Search
          </button>
        </form>
        <Suspense fallback={null}>
          <Results searchParams={searchParams} />
        </Suspense>
        <p className="text-sm text-neutral-500">Your organization can tell you its address, like recgames.app/your-league.</p>
      </section>

      <section className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
        <h2 className="text-lg font-semibold">Run a league</h2>
        <p className="text-sm text-neutral-500">
          Set up your organization, then run venues, schedules, scores, standings and brackets. RecGames is invite-only during the beta:
          request access and we&apos;ll email you a link to get started.
        </p>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link href="/request-access" className="rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700">
            Request access
          </Link>
          <span className="text-neutral-500">
            Already have an account?{" "}
            <Link href="/admin/login" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
              Log in
            </Link>
          </span>
        </div>
      </section>
    </main>
  );
}

async function Results({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { q } = await searchParams;
  // Strip characters that mean something in a filter or a LIKE pattern
  const term = (typeof q === "string" ? q : "")
    .replace(/[^\p{L}\p{N} -]/gu, "")
    .trim()
    .slice(0, 60);
  if (!term) return null;
  const supabase = await createClient();
  // Row-level security leaves out private organizations
  const { data } = await supabase
    .from("organizations")
    .select("slug, name")
    .or(`name.ilike.%${term}%,slug.ilike.%${term.replace(/ /g, "-")}%`)
    .order("name")
    .limit(8)
    .returns<{ slug: string; name: string }[]>();
  if (!data?.length) return <p className="text-sm text-neutral-500">No organization matches &ldquo;{term}&rdquo;. Check the spelling.</p>;
  return (
    <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {data.map((o) => (
        <li key={o.slug}>
          <Link
            href={`/${o.slug}`}
            className="flex items-center justify-between gap-3 py-3 hover:text-emerald-700 dark:hover:text-emerald-400"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium">{o.name}</span>
              <span className="block text-sm text-neutral-500">recgames.app/{o.slug}</span>
            </span>
            <span aria-hidden className="text-neutral-400">
              ›
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
