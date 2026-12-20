import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AutoSaveForm } from "@/components/form";
import { Card, Field, Input, Page, Switch } from "@/components/ui";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { savePlayer } from "../actions";

export const metadata: Metadata = { title: "Player" };

export default function PlayerPage({ params }: PageProps<"/[org]/admin/players/[player]">) {
  return (
    <Suspense fallback={<Page title="Player">Loading…</Page>}>
      <Player params={params} />
    </Suspense>
  );
}

async function Player({ params }: { params: PageProps<"/[org]/admin/players/[player]">["params"] }) {
  const { org: slug, player: id } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgStaff(found.id);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: player }, { data: contact }] = await Promise.all([
    supabase
      .from("players")
      .select("id, first_name, last_name, active")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle<{ id: string; first_name: string; last_name: string; active: boolean }>(),
    // Contact info is admin-only (row-level security), and only read on this admin page
    supabase
      .from("player_contacts")
      .select("email, phone")
      .eq("player_id", id)
      .maybeSingle<{ email: string | null; phone: string | null }>(),
  ]);
  if (!player) notFound();

  return (
    <Page title={`${player.first_name} ${player.last_name}`.trim()} back={{ href: `/${org.slug}/admin/players`, label: "Players" }}>
      <Card>
        <AutoSaveForm action={savePlayer.bind(null, org.id, player.id)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <Input name="first_name" defaultValue={player.first_name} required autoComplete="off" />
            </Field>
            <Field label="Last name">
              <Input name="last_name" defaultValue={player.last_name} autoComplete="off" />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" defaultValue={contact?.email ?? ""} autoComplete="off" />
            </Field>
            <Field label="Phone">
              <Input name="phone" type="tel" defaultValue={contact?.phone ?? ""} autoComplete="off" />
            </Field>
          </div>
          <Switch
            name="active"
            label="Active"
            hint="Inactive players stay on past rosters but don't show up when you build new ones"
            defaultChecked={player.active}
          />
        </AutoSaveForm>
      </Card>
    </Page>
  );
}
