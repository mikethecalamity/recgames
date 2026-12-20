import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createLeague } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import type { League } from "@/lib/types";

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
  const { data } = await supabase
    .from("leagues")
    .select("*")
    .eq("org_id", org.id)
    .order("is_main", { ascending: false })
    .order("name")
    .returns<League[]>();

  return (
    <Page title="Leagues" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <ul className="space-y-2">
        {(data ?? []).map((l) => (
          <li key={l.id}>
            <Link
              href={leagueAdminPath(org.slug, l.slug)}
              className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="truncate font-semibold">{l.name}</span>
                <span className="shrink-0 text-xs text-neutral-500">{l.is_main ? "Main league" : `/${org.slug}/${l.slug}`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div id="new">
        <Card title="New league">
          <ActionForm action={createLeague.bind(null, org.id)}>
            <Field label="Name">
              <Input name="name" required placeholder="Sunday Co-ed" autoComplete="off" />
            </Field>
            <Field
              label="Address (optional)"
              hint={`Where it lives on the web: /${org.slug}/sunday-coed. Left blank, it comes from the name.`}
            >
              <Input name="slug" placeholder="sunday-coed" autoCapitalize="none" autoComplete="off" spellCheck={false} />
            </Field>
            <div className="flex justify-end">
              <SubmitButton>Create league</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      </div>
    </Page>
  );
}
