import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { publicSeasonPath } from "@/app/paths";
import { leagueAdminPath } from "@/lib/organizations";
import { adminLeague } from "../../../admin-league";
import { createSeason } from "./actions";
import { dateRange } from "./format";

export const metadata: Metadata = { title: "Seasons" };

export default function SeasonsPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons">) {
  return (
    <Suspense fallback={<Page title="Seasons">Loading…</Page>}>
      <Seasons params={params} />
    </Suspense>
  );
}

async function Seasons({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const { data: seasons } = await supabase
    .from("seasons")
    .select("slug, name, is_private, starts_on, ends_on, teams(count)")
    .eq("league_id", league.id)
    .order("created_at", { ascending: false })
    .returns<
      { slug: string; name: string; is_private: boolean; starts_on: string | null; ends_on: string | null; teams: { count: number }[] }[]
    >();

  return (
    <Page title="Seasons" back={{ href: leagueAdminPath(org.slug, league.slug), label: league.name }}>
      {seasons?.length ? (
        <ul className="space-y-2">
          {seasons.map((s) => (
            <li key={s.slug}>
              <Link
                href={`${leagueAdminPath(org.slug, league.slug)}/seasons/${s.slug}`}
                className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate font-semibold">{s.name}</span>
                  {s.is_private && (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      Private
                    </span>
                  )}
                </span>
                <span className="mt-1 block text-sm text-neutral-500">
                  {[dateRange(s.starts_on, s.ends_on), `${s.teams[0]?.count ?? 0} teams`].filter(Boolean).join(" · ")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-neutral-500">No seasons yet. Make the first one below.</p>
      )}

      <div id="new">
        <Card title="New season">
          <ActionForm action={createSeason.bind(null, league.id)}>
            <Field label="Name">
              <Input name="name" required placeholder="Fall 2026" autoComplete="off" />
            </Field>
            <Field
              label="Address (optional)"
              hint={`Where it lives on the web: ${publicSeasonPath(org.slug, league, "fall-2026")}. Left blank, it comes from the name.`}
            >
              <Input name="season_slug" placeholder="fall-2026" autoCapitalize="none" autoComplete="off" spellCheck={false} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Starts">
                <Input name="starts_on" type="date" />
              </Field>
              <Field label="Ends">
                <Input name="ends_on" type="date" />
              </Field>
            </div>
            <div className="flex justify-end">
              <SubmitButton>Create season</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      </div>
    </Page>
  );
}
