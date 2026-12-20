import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { requireLeagueAdmin } from "@/lib/auth";
import { addPlayer } from "./actions";
import { PlayersList } from "./players-list";

export const metadata: Metadata = { title: "Players" };

export default function PlayersPage({ params }: PageProps<"/[league]/admin/players">) {
  return (
    <Suspense fallback={<Page title="Players">Loading…</Page>}>
      <Players params={params} />
    </Suspense>
  );
}

async function Players({ params }: { params: PageProps<"/[league]/admin/players">["params"] }) {
  const { league: slug } = await params;
  const { league, supabase } = await requireLeagueAdmin(slug);
  const { data } = await supabase
    .from("players")
    .select("id, first_name, last_name, active")
    .eq("league_id", league.id)
    .order("first_name")
    .order("last_name")
    .returns<{ id: string; first_name: string; last_name: string; active: boolean }[]>();
  const players = (data ?? []).map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim(), active: p.active }));

  return (
    <Page title="Players" back={{ href: `/${league.slug}/admin`, label: league.name }}>
      <p className="-mt-2 text-sm text-neutral-500">Everyone who has played in the league. Rosters pick from this list.</p>
      <Card>
        <PlayersList base={`/${league.slug}/admin/players`} players={players} />
      </Card>
      <Card title="Add a player">
        <ActionForm action={addPlayer.bind(null, league.slug)} resetOnSuccess>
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
