import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { leagueAdminPath } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";
import type { League, Organization } from "@/lib/types";

/** A league's latest seasons with "New season" and "All seasons" links (league dashboard and the organization home). */
export async function SeasonsCard({ org, league }: { org: Organization; league: League }) {
  const supabase = await createClient();
  const { data: seasons } = await supabase
    .from("seasons")
    .select("slug, name, is_private")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .limit(3)
    .returns<{ slug: string; name: string; is_private: boolean }[]>();
  const base = leagueAdminPath(org.slug, league.slug);
  return (
    <Card title="Seasons">
      {seasons?.length ? (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {seasons.map((s) => (
            <li key={s.slug} className="py-2 first:pt-0 last:pb-0">
              <Link href={`${base}/seasons/${s.slug}`} className="flex items-center justify-between gap-3 font-medium">
                <span className="truncate">{s.name}</span>
                {s.is_private && <span className="text-xs text-amber-700 dark:text-amber-400">Private</span>}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-neutral-500">No seasons yet.</p>
      )}
      <div className="flex flex-wrap gap-4 text-sm font-medium text-emerald-700 dark:text-emerald-400">
        <Link href={`${base}/seasons#new`} className="hover:underline">
          New season
        </Link>
        <Link href={`${base}/seasons`} className="hover:underline">
          All seasons
        </Link>
      </div>
    </Card>
  );
}

export function Tile({ href, title, children }: { href: string; title: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
    >
      <span className="text-lg font-semibold">{title}</span>
      <span className="mt-2 block text-sm text-neutral-500">{children}</span>
    </Link>
  );
}
