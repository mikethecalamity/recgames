import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/logo";
import { RichText } from "@/components/rich-text";
import { SponsorStrip } from "@/components/sponsor-strip";
import { findLeague, loadOrg } from "@/lib/org-load";
import { loadSponsors } from "@/lib/sponsors";
import type { League } from "@/lib/types";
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
  // The main league can be private while the organization is public: then only the other leagues show
  const league = (await findLeague(slug))?.league ?? null;
  // Admin rows are readable only by admins (org admins, the league's admins, site admins)
  const [{ count: orgAdmins }, { count: leagueAdmins }] = await Promise.all([
    supabase.from("org_admins").select("user_id", { count: "exact", head: true }).eq("org_id", org.id),
    supabase.from("league_admins").select("user_id, leagues!inner(org_id)", { count: "exact", head: true }).eq("leagues.org_id", org.id),
  ]);
  const isAdmin = (orgAdmins ?? 0) + (leagueAdmins ?? 0) > 0;
  const { data: others } = org.multiple_leagues
    ? await supabase.from("leagues").select("*").eq("org_id", org.id).eq("is_main", false).order("name").returns<League[]>()
    : { data: [] as League[] };
  const sponsors = await loadSponsors(supabase, org);

  return (
    <>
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
        {league?.homepage_url && (
          <a
            href={league.homepage_url}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Website ↗
          </a>
        )}
      </header>
      {org.about?.trim() && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">About {org.name}</h2>
          <RichText source={org.about} />
        </section>
      )}
      {org.multiple_leagues ? <ActiveSeasons org={org} /> : league && <SeasonList org={org} league={league} />}
      {!!others?.length && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Leagues</h2>
          <ul className="space-y-2">
            {others.map((l) => (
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
      {org.multiple_leagues && league && <SeasonList org={org} league={league} pastOnly />}
      <SponsorStrip sponsors={sponsors} />
    </>
  );
}
