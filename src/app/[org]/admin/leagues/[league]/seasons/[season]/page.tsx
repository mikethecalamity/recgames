import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActionForm, AutoSaveForm, SubmitButton } from "@/components/form";
import { HideWhilePending } from "@/components/undo-later";
import { Card, Field, Input, Page, Select } from "@/components/ui";
import { saveSeason, addTeam } from "../actions";
import { publicSeasonPath } from "@/app/paths";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { SeasonPrivacyButton } from "../../../../privacy-buttons";
import { loadSeason } from "../load";
import { DeleteSeason, Divisions } from "./season-controls";

export const metadata: Metadata = { title: "Season" };

export default function SeasonPage({ params }: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]">) {
  return (
    <Suspense fallback={<Page title="Season">Loading…</Page>}>
      <Season params={params} />
    </Suspense>
  );
}

interface TeamRow {
  id: string;
  name: string;
  color: string | null;
  division_id: string | null;
  team_players: { is_captain: boolean; players: { first_name: string; last_name: string } | null }[];
}

async function Season({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/seasons/[season]">["params"] }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const base = `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`;

  const [{ data: divisions }, { data: teams }] = await Promise.all([
    supabase
      .from("divisions")
      .select("id, name")
      .eq("season_id", season.id)
      .order("sort_order")
      .order("name")
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from("teams")
      .select("id, name, color, division_id, team_players(is_captain, players(first_name, last_name))")
      .eq("season_id", season.id)
      .order("sort_order")
      .order("name")
      .returns<TeamRow[]>(),
  ]);
  const divs = divisions ?? [];
  const all = teams ?? [];
  const groups = [
    ...divs.map((d) => ({ key: d.id, name: d.name, teams: all.filter((t) => t.division_id === d.id) })),
    { key: "none", name: divs.length ? "No division" : "", teams: all.filter((t) => !divs.some((d) => d.id === t.division_id)) },
  ].filter((g) => g.teams.length);

  return (
    <Page title={season.name} back={{ href: leagueAdminPath(org.slug, league.slug), label: league.name }}>
      <div className="-mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Link href={publicSeasonPath(org.slug, league, season.slug)} className="text-emerald-700 hover:underline dark:text-emerald-400">
          Public page
        </Link>
        <SeasonPrivacyButton seasonId={season.id} isPrivate={season.is_private} />
        {season.is_private && <span className="text-amber-700 dark:text-amber-400">Private: only league admins can see this season</span>}
      </div>

      <Card title="Season">
        <AutoSaveForm action={saveSeason.bind(null, league.id, season.id)}>
          <Field label="Name">
            <Input name="name" defaultValue={season.name} required autoComplete="off" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts">
              <Input name="starts_on" type="date" defaultValue={season.starts_on ?? ""} />
            </Field>
            <Field label="Ends">
              <Input name="ends_on" type="date" defaultValue={season.ends_on ?? ""} />
            </Field>
          </div>
        </AutoSaveForm>
      </Card>

      <Card title="Divisions">
        <Divisions leagueId={league.id} seasonId={season.id} divisions={divs} />
      </Card>

      <Card title={`Teams (${all.length})`}>
        {groups.length === 0 && <p className="text-sm text-neutral-500">No teams yet.</p>}
        {groups.map((g) => (
          <div key={g.key} className="space-y-1">
            {g.name && <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{g.name}</h3>}
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {g.teams.map((t) => {
                const captains = t.team_players
                  .filter((p) => p.is_captain && p.players)
                  .map((p) => p.players!.first_name + " " + p.players!.last_name);
                return (
                  <HideWhilePending key={t.id} id={t.id}>
                    <li>
                      <Link href={`${base}/teams/${t.id}`} className="flex items-center gap-3 py-3">
                        <span
                          aria-hidden
                          className="h-3 w-3 shrink-0 rounded-full border border-neutral-300 bg-neutral-200 dark:border-neutral-600 dark:bg-neutral-700"
                          style={t.color ? { backgroundColor: t.color, borderColor: t.color } : undefined}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{t.name}</span>
                          <span className="block truncate text-sm text-neutral-500">
                            {t.team_players.length} player{t.team_players.length === 1 ? "" : "s"}
                            {captains.length > 0 && ` · Captain ${captains.join(", ")}`}
                          </span>
                        </span>
                      </Link>
                    </li>
                  </HideWhilePending>
                );
              })}
            </ul>
          </div>
        ))}
        <ActionForm
          action={addTeam.bind(null, league.id, season.id)}
          resetOnSuccess
          className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800"
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Input name="name" required placeholder="Team name, like Net Gains" aria-label="New team name" autoComplete="off" />
            </div>
            {divs.length > 0 && (
              <div className="w-36 shrink-0">
                <Select name="division_id" aria-label="Division" defaultValue="">
                  <option value="">No division</option>
                  {divs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <Link href={`${base}/import`} className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
              Import teams from a sheet
            </Link>
            <SubmitButton>Add team</SubmitButton>
          </div>
        </ActionForm>
      </Card>

      <section className="space-y-3 rounded-xl border border-red-200 p-4 sm:p-6 dark:border-red-900">
        <h2 className="text-lg font-semibold text-red-700 dark:text-red-400">Delete season</h2>
        <DeleteSeason leagueId={league.id} seasonId={season.id} name={season.name} />
      </section>
    </Page>
  );
}
