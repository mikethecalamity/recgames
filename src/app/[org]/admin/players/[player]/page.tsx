import { everyRow } from "@/lib/paged";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { findNameMatches, type NamedPlayer } from "@/lib/name-match";
import { fieldValuesOf, type CustomField, type PlayerWithContact } from "@/lib/types";
import { MergePlayer } from "./merge-player";
import { PlayerEditor } from "./player-editor";

export const metadata: Metadata = { title: "Player" };

export default function PlayerPage({ params }: PageProps<"/[org]/admin/players/[player]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-8">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <PlayerDetails params={params} />
      </Suspense>
    </main>
  );
}

type TeamRow = {
  is_captain: boolean;
  teams: { name: string };
  seasons: { slug: string; name: string; leagues: { slug: string } };
};

async function PlayerDetails({ params }: { params: PageProps<"/[org]/admin/players/[player]">["params"] }) {
  const { org: orgSlug, player: playerParam } = await params;
  const { org: found } = await loadOrg(orgSlug);
  const { org, supabase } = await requireOrgStaff(found.id);

  // Player pages are addressed by id; links with the player's slug (their name) still work
  const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(playerParam);
  const { data: player } = await supabase
    .from("players")
    .select("*, player_contacts(*), player_field_values(values)")
    .eq("org_id", org.id)
    .eq(byId ? "id" : "slug", playerParam)
    .maybeSingle<PlayerWithContact>();
  if (!player) notFound();
  if (!byId) redirect(`/${org.slug}/admin/players/${player.id}`);

  const [{ data: fields }, others, { data: teams }] = await Promise.all([
    supabase.from("custom_fields").select("*").eq("org_id", org.id).order("sort_order").returns<CustomField[]>(),
    everyRow<NamedPlayer & { id: string }>((from, to) =>
      supabase
        .from("players")
        .select("id, slug, first_name, last_name")
        .eq("org_id", org.id)
        .neq("id", player.id)
        .order("first_name")
        .order("last_name")
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("team_players")
      .select("is_captain, teams(name), seasons(slug, name, leagues(slug))")
      .eq("player_id", player.id)
      .returns<TeamRow[]>(),
  ]);
  const suggestions = findNameMatches(player.first_name, player.last_name, others);
  const memberOf = teams ?? [];

  return (
    <>
      <a href={`/${org.slug}/admin/players`} className="text-sm text-neutral-500 hover:underline">
        ← Players
      </a>
      <PlayerEditor orgId={org.id} player={player} fields={fields ?? []}>
        <Card title="Info">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-neutral-500">Email</dt>
            <dd>{player.player_contacts?.email || "—"}</dd>
            <dt className="text-neutral-500">Phone</dt>
            <dd>{player.player_contacts?.phone || "—"}</dd>
            <dt className="text-neutral-500">Seasons</dt>
            <dd>
              {memberOf.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {memberOf.map((m) => (
                    <li key={`${m.seasons.slug}:${m.teams.name}`}>
                      <a
                        href={`/${org.slug}/admin/leagues/${m.seasons.leagues.slug}/seasons/${m.seasons.slug}`}
                        title={[m.teams.name, m.is_captain && "Captain"].filter(Boolean).join(" · ")}
                        className="inline-flex items-center gap-1 rounded-full border border-neutral-200 px-2.5 py-0.5 text-xs font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                      >
                        {m.seasons.name}
                        {m.is_captain && <span className="text-amber-500">★</span>}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                "—"
              )}
            </dd>
            {(fields ?? []).map((f) => (
              <Detail key={f.id} label={f.name} value={fieldValuesOf(player)[f.id]} />
            ))}
          </dl>
        </Card>
      </PlayerEditor>

      {others.length > 0 && (
        <Card title="Merge a duplicate">
          <MergePlayer
            orgId={org.id}
            playerId={player.id}
            playerName={`${player.first_name} ${player.last_name}`.trim()}
            suggestions={suggestions}
            others={others.map((o) => ({ slug: o.slug, name: `${o.first_name} ${o.last_name}`.trim() }))}
          />
        </Card>
      )}
    </>
  );
}

function Detail({ label, value }: { label: string; value: string | number | undefined }) {
  return (
    <>
      <dt className="text-neutral-500">{label}</dt>
      <dd>{value === undefined || value === "" ? "—" : value}</dd>
    </>
  );
}
