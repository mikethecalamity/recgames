import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { saveLeagueTemplate } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page, Select } from "@/components/ui";
import { HideWhilePending } from "@/components/undo-later";
import { requireOrgAdmin } from "@/lib/auth";
import { sportOf } from "@/lib/games/sports";
import { loadOrg } from "@/lib/org-load";
import { DeleteLeagueTemplateButton } from "../delete-league";

export const metadata: Metadata = { title: "League templates" };

type Props = PageProps<"/[org]/admin/league-templates">;

export default function LeagueTemplatesPage(props: Props) {
  return (
    <Suspense fallback={<Page title="League templates">Loading…</Page>}>
      <LeagueTemplates {...props} />
    </Suspense>
  );
}

async function LeagueTemplates({ params, searchParams }: Props) {
  const { from } = await searchParams; // "Save as template" on a league
  const { org: found } = await loadOrg((await params).org);
  const { org, supabase } = await requireOrgAdmin(found.id);
  if (!org.multiple_leagues) notFound();
  const [{ data: templates }, { data: leagues }] = await Promise.all([
    supabase
      .from("league_templates")
      .select("id, name, settings")
      .eq("org_id", org.id)
      .order("name")
      .returns<{ id: string; name: string; settings: { sport: string } }[]>(),
    supabase.from("leagues").select("id, name").eq("org_id", org.id).order("name").returns<{ id: string; name: string }[]>(),
  ]);
  const source = leagues?.find((l) => l.id === from);
  return (
    <Page title="League templates" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <Card title={`Templates (${templates?.length ?? 0})`}>
        {templates?.length ? (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {templates.map((t) => (
              <HideWhilePending key={t.id} id={t.id}>
                <li className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                  <Link href={`/${org.slug}/admin/league-templates/${t.id}`} className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{t.name}</span>
                    <span className="block text-sm text-neutral-500">{sportOf(t.settings.sport).label}</span>
                  </Link>
                  <DeleteLeagueTemplateButton orgId={org.id} templateId={t.id} name={t.name} />
                </li>
              </HideWhilePending>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">No templates yet. New leagues can start from one, or from any of your leagues.</p>
        )}
      </Card>
      <Card title="New template">
        <ActionForm key={source?.id} action={saveLeagueTemplate.bind(null, org.id)}>
          <Field label="Name">
            <Input name="name" required maxLength={100} autoComplete="off" placeholder="Weeknight volleyball" defaultValue={source?.name} />
          </Field>
          <Field
            label="Start from"
            hint="Picking a league copies its settings, contact rules, venues and playoff brackets as they are now. You can change them next."
          >
            <Select name="league" defaultValue={source?.id ?? ""}>
              <option value="">Start fresh</option>
              {(leagues ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end">
            <SubmitButton>Create template</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </Page>
  );
}
