import type { Metadata } from "next";
import { Suspense } from "react";
import { publicLeaguePath } from "@/app/paths";
import { ActionForm, SubmitButton } from "@/components/form";
import { StartOptions } from "@/components/start-options";
import { Card, Field, Input, Page, Select } from "@/components/ui";
import { NameAddress } from "@/components/web-address";
import { leagueHome } from "@/lib/organizations";
import { seasonStarts } from "@/lib/season-source";
import { adminLeague } from "../../../../admin-league";
import { createSeason } from "../actions";

export const metadata: Metadata = { title: "New season" };

type Props = PageProps<"/[org]/admin/leagues/[league]/seasons/new">;

export default function NewSeasonPage({ params }: Props) {
  return (
    <Suspense fallback={<Page title="New season">Loading…</Page>}>
      <NewSeason params={params} />
    </Suspense>
  );
}

async function NewSeason({ params }: { params: Props["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const starts = await seasonStarts(supabase, league);
  return (
    <Page title="New season" back={leagueHome(org, league)}>
      <Card>
        <ActionForm action={createSeason.bind(null, league.id)} className="space-y-5">
          {starts.length > 0 && (
            <Field
              label="Start from"
              hint="Picking a season or template copies its settings, venues, times, game days and playoff brackets. Teams, games and sponsors aren't copied."
            >
              <Select name="from" defaultValue="">
                <option value="">Start fresh (league settings)</option>
                <StartOptions starts={starts} />
              </Select>
            </Field>
          )}
          <NameAddress base={publicLeaguePath(org.slug, league)} field="season_slug" placeholder="Fall 2026" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts">
              <Input name="starts_on" type="date" />
            </Field>
            <Field label="Ends">
              <Input name="ends_on" type="date" />
            </Field>
          </div>
          <div className="flex justify-end border-t border-neutral-200 pt-3 dark:border-neutral-800">
            <SubmitButton>Create season</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </Page>
  );
}
