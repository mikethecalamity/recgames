import Link from "next/link";
import { dateRange } from "@/app/[org]/admin/leagues/[league]/seasons/format";
import { publicLeaguePath, publicSeasonPath } from "@/app/paths";
import { Logo } from "@/components/logo";
import { SponsorStrip } from "@/components/sponsor-strip";
import { photoUrl } from "@/lib/photos";
import { loadSponsors, logoPathFor, type SponsorsMode } from "@/lib/sponsors";
import { findLeague } from "@/lib/org-load";
import { SeasonSchedule } from "@/app/[org]/season-schedule";
import { createClient } from "@/lib/supabase/server";
import type { League, Organization } from "@/lib/types";

export interface SeasonRow {
  id: string;
  slug: string;
  name: string;
  starts_on: string | null;
  ends_on: string | null;
  logo_path?: string | null;
  sponsors_mode?: SponsorsMode;
}

/** A season by addresses (no leagueSlug: the main league's). Row-level security hides private ones; null when it isn't there. */
export async function getSeason(orgSlug: string, leagueSlug: string | undefined, seasonSlug: string) {
  const found = await findLeague(orgSlug, leagueSlug);
  if (!found) return null;
  const { org, league, supabase } = found;
  const { data: season } = await supabase
    .from("seasons")
    .select("*") // tolerates columns that haven't landed yet
    .eq("league_id", league.id)
    .eq("slug", seasonSlug)
    .maybeSingle<SeasonRow>();
  return season ? { org, league, season } : null;
}

/** A league's seasons, newest first. */
export async function SeasonList({ org, league }: { org: Organization; league: League }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("seasons")
    .select("slug, name, starts_on, ends_on, archived_at")
    .eq("league_id", league.id)
    .order("starts_on", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .returns<(Pick<SeasonRow, "slug" | "name" | "starts_on" | "ends_on"> & { archived_at: string | null })[]>();
  if (!data?.length) return <p className="text-neutral-500">No seasons yet.</p>;
  const active = data.filter((s) => !s.archived_at);
  const past = data.filter((s) => s.archived_at);
  const list = (items: typeof data) => (
    <ul className="space-y-2">
      {items.map((s) => (
        <li key={s.slug}>
          <Link
            href={league.is_main ? `/${org.slug}/${s.slug}` : `/${org.slug}/${league.slug}/${s.slug}`}
            className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
          >
            <span className="block truncate font-semibold">{s.name}</span>
            {dateRange(s.starts_on, s.ends_on) && (
              <span className="block text-sm text-neutral-500">{dateRange(s.starts_on, s.ends_on)}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-6">
      {active.length > 0 && list(active)}
      {past.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Past seasons</h2>
          {list(past)}
        </section>
      )}
    </div>
  );
}

interface TeamRow {
  id: string;
  name: string;
  color: string | null;
  division_id: string | null;
}

interface RosterName {
  team_id: string;
  first_name: string;
  last_name: string;
  is_captain: boolean;
}

/** A season's names as this visitor may see them (public_roster shortens last names when the setting says so). */
async function publicRoster(supabase: Awaited<ReturnType<typeof createClient>>, seasonId: string): Promise<RosterName[]> {
  const { data, error } = await supabase.rpc("public_roster", { p_season: seasonId });
  if (!error) return data as RosterName[];
  if (error.code !== "PGRST202") throw new Error(`Couldn't load the rosters: ${error.message}`);
  // The function hasn't landed yet: read the rows as before
  const old = await supabase
    .from("team_players")
    .select("team_id, is_captain, players(first_name, last_name)")
    .eq("season_id", seasonId)
    .returns<{ team_id: string; is_captain: boolean; players: { first_name: string; last_name: string } | null }[]>();
  if (old.error) throw new Error(`Couldn't load the rosters: ${old.error.message}`);
  return old.data.flatMap((r) => (r.players ? [{ team_id: r.team_id, is_captain: r.is_captain, ...r.players }] : []));
}

export async function SeasonView({ org, league, season }: { org: Organization; league: League; season: SeasonRow }) {
  const supabase = await createClient();

  // Names only: contact details are in a table the public can't read
  const [{ data: divisions }, { data: teams }, names, sponsors] = await Promise.all([
    supabase
      .from("divisions")
      .select("id, name")
      .eq("season_id", season.id)
      .order("sort_order")
      .order("name")
      .returns<{ id: string; name: string }[]>(),
    supabase
      .from("teams")
      .select("id, name, color, division_id")
      .eq("season_id", season.id)
      .order("sort_order")
      .order("name")
      .returns<TeamRow[]>(),
    publicRoster(supabase, season.id),
    loadSponsors(supabase, org, league.id, season),
  ]);
  const logo = logoPathFor(org, league, season);
  const divs = divisions ?? [];
  const all = teams ?? [];
  const groups = [
    ...divs.map((d) => ({ key: d.id, name: d.name, teams: all.filter((t) => t.division_id === d.id) })),
    { key: "none", name: divs.length ? "No division" : "", teams: all.filter((t) => !divs.some((d) => d.id === t.division_id)) },
  ].filter((g) => g.teams.length);
  const range = dateRange(season.starts_on, season.ends_on);
  const teamBase = `${publicSeasonPath(org.slug, league, season.slug)}/teams`;

  return (
    <>
      {logo && (
        // Washed-out logo behind the schedule, as behind RecDraft's draft board
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 -z-10 bg-contain bg-center bg-no-repeat opacity-[0.07] grayscale-[30%] dark:opacity-[0.09]"
          style={{ backgroundImage: `url(${photoUrl(logo)})`, backgroundSize: "min(70vw, 70vh)" }}
        />
      )}
      <header>
        <Link href={publicLeaguePath(org.slug, league)} className="text-sm text-neutral-500 hover:underline">
          ← {league.is_main ? org.name : league.name}
        </Link>
        <div className="flex items-center gap-3">
          <Logo path={logo} />
          <h1 className="text-3xl font-extrabold tracking-tight">{season.name}</h1>
        </div>
        {range && <p className="text-sm text-neutral-500">{range}</p>}
      </header>
      <SeasonSchedule seasonId={season.id} league={league} teams={all} divisions={divs} teamBase={teamBase}>
        {groups.length === 0 && <p className="text-neutral-500">No teams yet.</p>}
        {groups.map((g) => (
          <section key={g.key} className="space-y-3">
            {g.name && <h2 className="text-lg font-semibold">{g.name}</h2>}
            <div className="grid gap-3 sm:grid-cols-2">
              {g.teams.map((t) => {
                const roster = names
                  .filter((p) => p.team_id === t.id)
                  .map((p) => ({ name: `${p.first_name} ${p.last_name}`.trim(), captain: p.is_captain }))
                  .sort((a, b) => Number(b.captain) - Number(a.captain) || a.name.localeCompare(b.name));
                return (
                  <article key={t.id} className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
                    <h3 className="flex items-center gap-2 font-semibold">
                      <span
                        aria-hidden
                        className="h-3 w-3 shrink-0 rounded-full bg-neutral-300 dark:bg-neutral-600"
                        style={t.color ? { backgroundColor: t.color } : undefined}
                      />
                      <Link href={`${teamBase}/${t.id}`} className="truncate hover:underline">
                        {t.name}
                      </Link>
                    </h3>
                    <ul className="mt-2 space-y-0.5 text-sm text-neutral-600 dark:text-neutral-300">
                      {roster.map((p, i) => (
                        <li key={i}>
                          {p.name}
                          {p.captain && <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">Captain</span>}
                        </li>
                      ))}
                      {roster.length === 0 && <li className="text-neutral-500">No players yet</li>}
                    </ul>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </SeasonSchedule>
      <SponsorStrip sponsors={sponsors} />
    </>
  );
}
