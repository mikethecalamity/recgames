import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { addPlayer } from "./actions";
import { PlayersList } from "./players-list";

export const metadata: Metadata = { title: "Players" };

export default function PlayersPage({ params }: PageProps<"/[org]/admin/players">) {
  return (
    <Suspense fallback={<Page title="Players">Loading…</Page>}>
      <Players params={params} />
    </Suspense>
  );
}

async function Players({ params }: { params: PageProps<"/[org]/admin/players">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgStaff(found.id);
  const { data } = await supabase
    .from("players")
    .select("id, first_name, last_name, active")
    .eq("org_id", org.id)
    .order("first_name")
    .order("last_name")
    .returns<{ id: string; first_name: string; last_name: string; active: boolean }[]>();
  const players = (data ?? []).map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), active: p.active }));

  return (
    <Page title="Players" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <p className="-mt-2 text-sm text-neutral-500">Everyone who plays in the organization. Rosters pick from this list.</p>
      <Card>
        <PlayersList base={`/${org.slug}/admin/players`} players={players} />
      </Card>
      <Card title="Add a player">
        <ActionForm action={addPlayer.bind(null, org.id)} resetOnSuccess>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <Input name="first_name" required autoComplete="off" placeholder="Maya" />
            </Field>
            <Field label="Last name">
              <Input name="last_name" autoComplete="off" placeholder="Okafor" />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" autoComplete="off" placeholder="maya@example.com" />
            </Field>
            <Field label="Phone">
              <Input name="phone" type="tel" autoComplete="off" placeholder="555 010 0123" />
            </Field>
          </div>
          <div className="flex justify-end">
            <SubmitButton>Add player</SubmitButton>
          </div>
        </ActionForm>
      </Card>
    </Page>
  );
}
