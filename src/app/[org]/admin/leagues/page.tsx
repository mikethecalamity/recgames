import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createLeague } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { StartOptions } from "@/components/start-options";
import { Card, Field, Page, Select } from "@/components/ui";
import { HideWhilePending } from "@/components/undo-later";
import { NameAddress } from "@/components/web-address";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import type { League } from "@/lib/types";
import { DeleteLeagueButton } from "../delete-league";

export const metadata: Metadata = { title: "Leagues" };

export default function LeaguesPage({ params }: PageProps<"/[org]/admin/leagues">) {
  return (
    <Suspense fallback={<Page title="Leagues">Loading…</Page>}>
      <Leagues params={params} />
    </Suspense>
  );
}

async function Leagues({ params }: { params: PageProps<"/[org]/admin/leagues">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgAdmin(found.id);
  if (!org.multiple_leagues) notFound();
  const [{ data }, { data: templates }] = await Promise.all([
    supabase.from("leagues").select("*").eq("org_id", org.id).order("name").returns<League[]>(),
    supabase.from("league_templates").select("id, name").eq("org_id", org.id).order("name").returns<{ id: string; name: string }[]>(),
  ]);
  const starts = [
    ...(templates ?? []).map((t) => ({ ...t, group: "Templates" })),
    ...(data ?? []).map((l) => ({ id: l.id, name: l.name, group: "Leagues" })),
  ];

  return (
    <Page title="Leagues" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <ul className="space-y-2">
        {(data ?? []).map((l) => (
          <HideWhilePending key={l.id} id={l.id}>
            <li className="flex items-center gap-2 rounded-xl border border-neutral-200 pr-2 transition hover:border-emerald-500 dark:border-neutral-800">
              <Link href={leagueAdminPath(org.slug, l.slug)} className="flex min-w-0 flex-1 items-center justify-between gap-3 p-4">
                <span className="truncate font-semibold">{l.name}</span>
                <span className="min-w-0 truncate text-xs text-neutral-500">
                  /{org.slug}/{l.slug}
                </span>
              </Link>
              {(data ?? []).length > 1 && <DeleteLeagueButton orgId={org.id} leagueId={l.id} name={l.name} />}
            </li>
          </HideWhilePending>
        ))}
      </ul>
      <div id="new">
        <Card title="New league">
          <ActionForm action={createLeague.bind(null, org.id)}>
            <Field
              label="Start from"
              hint="Picking a template or league copies its settings, contact rules, venues and playoff brackets. Not its seasons."
            >
              <Select name="from" defaultValue="">
                <option value="">Start fresh</option>
                <StartOptions starts={starts} />
              </Select>
            </Field>
            <NameAddress base={`/${org.slug}`} field="slug" placeholder="Sunday Co-ed" />
            <div className="flex justify-end">
              <SubmitButton>Create league</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      </div>
    </Page>
  );
}
