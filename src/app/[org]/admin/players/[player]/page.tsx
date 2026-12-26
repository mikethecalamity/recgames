import { everyRow } from "@/lib/paged";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { Trophy } from "@/components/trophy";
import { requireOrgStaff } from "@/lib/auth";
import { championsOf } from "@/lib/games/brackets";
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
  teams: {
    id: string;
    name: string;
    team_players: { players: { first_name: string; last_name: string } }[];
    seasons: {
      slug: string;
      name: string;
      starts_on: string | null;
      leagues: { slug: string; name: string };
      events: { matches: Parameters<typeof championsOf>[0] } | null;
    };
  };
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

  const [{ data: fields }, others, { data: teams, error: teamsError }] = await Promise.all([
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
      .select(
        `is_captain, teams!inner(id, name, team_players(players(first_name, last_name)), seasons!inner(slug, name, starts_on, leagues!inner(slug, name),
          events(matches(status, winner_team_id, home_team_id, bracket_key, part, bracket_round, position, home_source, away_source, if_necessary, format, sets))))`,
      )
      .eq("player_id", player.id)
      .eq("teams.team_players.is_captain", true)
      .not("teams.seasons.events.matches.bracket_id", "is", null)
      .returns<TeamRow[]>(),
  ]);
  const suggestions = findNameMatches(player.first_name, player.last_name, others);
  if (teamsError) throw new Error(`Couldn't load their seasons: ${teamsError.message}`);
  // Newest first
  const memberOf = teams
    .map((t) => ({ captain: t.is_captain, team: t.teams, season: t.teams.seasons }))
    .sort(
      (a, b) => (b.season.starts_on ?? "9999").localeCompare(a.season.starts_on ?? "9999") || a.season.name.localeCompare(b.season.name),
    );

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
                  {memberOf.map(({ captain, team, season }) => (
                    <li key={team.id}>
                      <a
                        href={`/${org.slug}/admin/leagues/${season.leagues.slug}/seasons/${season.slug}`}
                        title={[team.name, captain && "Captain"].filter(Boolean).join(" · ")}
                        className="inline-flex items-center gap-1 rounded-full border border-blue-300 bg-blue-50 px-2.5 py-0.5 text-xs font-medium hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/50 dark:hover:bg-blue-900/50"
                      >
                        {season.name}
                        {captain && <span className="text-amber-500">★</span>}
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

      {memberOf.length > 0 && (
        <Card title="Season history">
          <ul className="space-y-1.5 text-sm">
            {memberOf.map(({ team, season }) => (
              <li key={team.id} className="border-l-4 border-blue-600 pl-2 break-words">
                <span className="font-semibold">{season.name}</span>
                {org.multiple_leagues && ` · ${season.leagues.name}`} · {team.name}
                {championsOf(season.events?.matches ?? []).includes(team.id) && (
                  <>
                    {" "}
                    <Trophy />
                  </>
                )}
                {team.team_players.length > 0 &&
                  ` · ${team.team_players.map(({ players: p }) => `${p.first_name} ${p.last_name}`.trim()).join(", ")}`}
              </li>
            ))}
          </ul>
        </Card>
      )}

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
