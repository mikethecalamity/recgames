import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AutoSaveForm } from "@/components/form";
import { Card, Field, Input, Page, Select } from "@/components/ui";
import { saveTeam } from "../../../actions";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { contactNeed, leagueAdminPath } from "@/lib/organizations";
import { loadSeason } from "../../../load";
import { AddPlayer, DeleteTeam, Roster } from "./roster";

export const metadata: Metadata = { title: "Team" };

const SWATCHES = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899", "#6b7280"];

export default function TeamPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/teams/[team]">) {
  return (
    <Suspense fallback={<Page title="Team">Loading…</Page>}>
      <Team params={params} />
    </Suspense>
  );
}

const personName = (p: { first_name: string; last_name: string }) => `${p.first_name} ${p.last_name}`.trim();

async function Team({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/teams/[team]">["params"] }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug, team: teamId } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  if (!/^[0-9a-f-]{36}$/i.test(teamId)) notFound();

  const [{ data: team }, { data: divisions }, { data: roster }, { data: everyone }, { data: taken }] = await Promise.all([
    supabase
      .from("teams")
      .select("id, name, color, division_id")
      .eq("id", teamId)
      .eq("season_id", season.id)
      .maybeSingle<{ id: string; name: string; color: string | null; division_id: string | null }>(),
    supabase
      .from("divisions")
      .select("id, name")
      .eq("season_id", season.id)
      .order("sort_order")
      .order("name")
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from("team_players")
      .select("player_id, is_captain, players(first_name, last_name, player_contacts(email, phone))")
      .eq("team_id", teamId)
      .returns<
        {
          player_id: string;
          is_captain: boolean;
          players: { first_name: string; last_name: string; player_contacts: { email: string | null; phone: string | null } | null } | null;
        }[]
      >(),
    supabase
      .from("players")
      .select("id, first_name, last_name")
      .eq("org_id", org.id)
      .eq("active", true)
      .order("first_name")
      .order("last_name")
      .returns<{ id: string; first_name: string; last_name: string }[]>(),
    // A player can be on one team per season
    supabase.from("team_players").select("player_id").eq("season_id", season.id).returns<{ player_id: string }[]>(),
  ]);
  if (!team) notFound();

  const takenIds = new Set((taken ?? []).map((t) => t.player_id));
  const players = (roster ?? [])
    .map((r) => ({
      id: r.player_id,
      name: r.players ? personName(r.players) : "Unknown",
      captain: r.is_captain,
      // Only what's missing goes to the browser, never the contact info itself
      needs: r.players ? contactNeed(org.contact_rule, r.players.player_contacts ?? { email: null, phone: null }) : null,
      href: `/${org.slug}/admin/players/${r.player_id}`,
    }))
    .sort((a, b) => Number(b.captain) - Number(a.captain) || a.name.localeCompare(b.name));
  const available = (everyone ?? []).filter((p) => !takenIds.has(p.id)).map((p) => ({ id: p.id, name: personName(p) }));
  const swatches = team.color && !SWATCHES.includes(team.color) ? [team.color, ...SWATCHES] : SWATCHES;

  return (
    <Page title={team.name} back={{ href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}/teams`, label: "Teams" }}>
      <Card title="Team">
        <AutoSaveForm action={saveTeam.bind(null, league.id, team.id)}>
          <Field label="Name">
            <Input name="name" defaultValue={team.name} required autoComplete="off" />
          </Field>
          {(divisions?.length ?? 0) > 0 && (
            <Field label="Division">
              <Select name="division_id" defaultValue={team.division_id ?? ""}>
                <option value="">No division</option>
                {divisions!.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Color</legend>
            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer">
                <input type="radio" name="color" value="" defaultChecked={!team.color} className="peer sr-only" />
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-neutral-400 text-xs text-neutral-500 peer-checked:ring-2 peer-checked:ring-emerald-500 peer-checked:ring-offset-2 peer-focus-visible:ring-2 dark:peer-checked:ring-offset-neutral-950">
                  None
                </span>
              </label>
              {swatches.map((c) => (
                <label key={c} className="cursor-pointer">
                  <input type="radio" name="color" value={c} defaultChecked={team.color === c} className="peer sr-only" aria-label={c} />
                  <span
                    className="block h-9 w-9 rounded-full peer-checked:ring-2 peer-checked:ring-emerald-500 peer-checked:ring-offset-2 peer-focus-visible:ring-2 dark:peer-checked:ring-offset-neutral-950"
                    style={{ backgroundColor: c }}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </AutoSaveForm>
      </Card>

      <Card title={`Roster (${players.length})`}>
        <Roster leagueId={league.id} teamId={team.id} players={players} />
        <div className="border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <AddPlayer leagueId={league.id} teamId={team.id} available={available} />
        </div>
      </Card>

      <DeleteTeam
        leagueId={league.id}
        teamId={team.id}
        name={team.name}
        seasonHref={`${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`}
      />
    </Page>
  );
}
