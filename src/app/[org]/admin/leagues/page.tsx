import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createLeague } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { StartOptions } from "@/components/start-options";
import { Card, Field, Page, Select } from "@/components/ui";
import { NameAddress } from "@/components/web-address";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import type { League } from "@/lib/types";

export const metadata: Metadata = { title: "New league" };

export default function LeaguesPage({ params }: PageProps<"/[org]/admin/leagues">) {
  return (
    <Suspense fallback={<Page title="New league">Loading…</Page>}>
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
    <Page title="New league" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <Card>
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
    </Page>
  );
}
