import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { StartOptions } from "@/components/start-options";
import { Card, Field, Input, Page, Select } from "@/components/ui";
import { HideWhilePending } from "@/components/undo-later";
import { leagueAdminPath, leagueHome } from "@/lib/organizations";
import { seasonStarts } from "@/lib/season-source";
import { adminLeague } from "../../../admin-league";
import { createSeasonTemplate } from "../seasons/actions";
import { DeleteSeasonButton } from "../seasons/[season]/season-controls";

export const metadata: Metadata = { title: "Season templates" };

type Props = PageProps<"/[org]/admin/leagues/[league]/templates">;

export default function SeasonTemplatesPage(props: Props) {
  return (
    <Suspense fallback={<Page title="Season templates">Loading…</Page>}>
      <SeasonTemplates {...props} />
    </Suspense>
  );
}

async function SeasonTemplates({ params, searchParams }: Props) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { from } = await searchParams; // "Save as template" on a season
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  const [starts, { data }] = await Promise.all([
    seasonStarts(supabase, league),
    supabase.from("seasons").select("*").eq("league_id", league.id).eq("is_template", true).order("name").returns<Template[]>(),
  ]);
  const templates = data ?? [];
  const source = starts.find((s) => s.id === from);
  return (
    <Page title="Season templates" back={leagueHome(org, league)}>
      <Card title={`Templates (${templates.length})`}>
        {templates.length ? (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {templates.map((t) => (
              <HideWhilePending key={t.id} id={t.id}>
                <li className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <Link
                    href={`${leagueAdminPath(org.slug, league.slug)}/seasons/${t.slug}`}
                    className="min-w-0 flex-1 truncate font-medium"
                  >
                    {t.name}
                  </Link>
                  <DeleteSeasonButton leagueId={league.id} seasonId={t.id} name={t.name} template />
                </li>
              </HideWhilePending>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">No templates yet. New seasons can start from one, and from any past season too.</p>
        )}
      </Card>
      <Card title="New template">
        <ActionForm key={source?.id} action={createSeasonTemplate.bind(null, league.id)}>
          <Field label="Name">
            <Input name="name" required maxLength={100} autoComplete="off" placeholder="Spring" defaultValue={source?.name} />
          </Field>
          {starts.length > 0 && (
            <Field label="Start from" hint="Copies its settings, venues, times, game days and playoff brackets. You can change them after.">
              <Select name="from" defaultValue={source?.id ?? ""}>
                <option value="">Start fresh (league settings)</option>
                <StartOptions starts={starts} />
              </Select>
            </Field>
          )}
          <div className="flex justify-end">
            <SubmitButton>Create template</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </Page>
  );
}

interface Template {
  id: string;
  slug: string;
  name: string;
}
