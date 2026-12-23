import Link from "next/link";
import { dateRange } from "@/app/[org]/admin/leagues/[league]/seasons/format";
import { publicLeaguePath, publicSeasonPath } from "@/app/paths";
import { Logo } from "@/components/logo";
import { SponsorStrip } from "@/components/sponsor-strip";
import { photoUrl } from "@/lib/photos";
import { loadSponsors, logoPathFor, type SponsorsMode } from "@/lib/sponsors";
import { findLeague, findSeason } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { runsLeague, SeasonSchedule } from "@/app/[org]/season-schedule";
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
  const season = await findSeason<SeasonRow>(supabase, league.id, seasonSlug);
  return season ? { org, league, season } : null;
}

type SeasonItem = Pick<SeasonRow, "slug" | "name" | "starts_on" | "ends_on">;

/** One season to open. `leagueName` when it's listed beside other leagues' seasons. */
function SeasonCard({ href, season, leagueName }: { href: string; season: SeasonItem; leagueName?: string }) {
  const dates = dateRange(season.starts_on, season.ends_on);
  return (
    <Link
      href={href}
      className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
    >
      {leagueName && <span className="block truncate text-sm font-medium text-emerald-700 dark:text-emerald-400">{leagueName}</span>}
      <span className="block truncate font-semibold">{season.name}</span>
      {dates && <span className="block text-sm text-neutral-500">{dates}</span>}
    </Link>
  );
}

/** Every league's active seasons, one block for each league and season, newest first. For organizations with several leagues. */
export async function ActiveSeasons({ org }: { org: Organization }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("seasons")
    .select("id, slug, name, starts_on, ends_on, leagues!inner(name, slug, is_main, org_id)")
    .eq("leagues.org_id", org.id)
    .is("archived_at", null)
    .order("starts_on", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .returns<(SeasonItem & { id: string; leagues: Pick<League, "name" | "slug" | "is_main"> })[]>();
  if (!data?.length) return <p className="text-neutral-500">No seasons yet.</p>;
  return (
    <ul className="space-y-2">
      {data.map((s) => (
        <li key={s.id}>
          <SeasonCard href={publicSeasonPath(org.slug, s.leagues, s.slug)} season={s} leagueName={s.leagues.name} />
        </li>
      ))}
    </ul>
  );
}

/** A league's seasons, newest first. `pastOnly`: its active ones are already on the page (ActiveSeasons). */
export async function SeasonList({ org, league, pastOnly = false }: { org: Organization; league: League; pastOnly?: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("seasons")
    .select("slug, name, starts_on, ends_on, archived_at")
    .eq("league_id", league.id)
    .order("starts_on", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .returns<(SeasonItem & { archived_at: string | null })[]>();
  if (!data?.length) return pastOnly ? null : <p className="text-neutral-500">No seasons yet.</p>;
  const active = data.filter((s) => !s.archived_at);
  const past = data.filter((s) => s.archived_at);
  const list = (items: typeof data) => (
    <ul className="space-y-2">
      {items.map((s) => (
        <li key={s.slug}>
          <SeasonCard href={publicSeasonPath(org.slug, league, s.slug)} season={s} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-6">
      {!pastOnly && active.length > 0 && list(active)}
      {past.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{pastOnly ? `${league.name}: past seasons` : "Past seasons"}</h2>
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
}

interface RosterName {
  team_id: string;
  first_name: string;
  last_name: string;
  is_captain: boolean;
}

/** A season's names as this visitor may see them (public_roster shortens last names when the setting says so). Null: not read. */
async function publicRoster(supabase: Awaited<ReturnType<typeof createClient>>, seasonId: string): Promise<RosterName[] | null> {
  const out: RosterName[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.rpc("public_roster", { p_season: seasonId }).range(from, from + 999);
    if (error) {
      console.error("Couldn't load the rosters", error.message);
      return null;
    }
    out.push(...(data as RosterName[]));
    if (data.length < 1000) return out;
  }
}

export async function SeasonView({ org, league, season }: { org: Organization; league: League; season: SeasonRow }) {
  const supabase = await createClient();

  // Names only: contact details are in a table the public can't read
  const [{ data: teams }, names, sponsors, admin] = await Promise.all([
    supabase.from("teams").select("id, name, color").eq("season_id", season.id).order("name").returns<TeamRow[]>(),
    publicRoster(supabase, season.id),
    loadSponsors(supabase, org, league.id, season),
    runsLeague(league.id, org.id),
  ]);
  const logo = logoPathFor(org, league, season);
  const all = teams ?? [];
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
        {/* Admins come here from the season's dashboard, so back takes them there */}
        <Link
          href={admin ? `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}` : publicLeaguePath(org.slug, league)}
          className="text-sm text-neutral-500 hover:underline"
        >
          ← {admin ? "Season admin" : league.is_main ? org.name : league.name}
        </Link>
        <div className="flex items-center gap-3">
          <Logo path={logo} />
          <h1 className="text-3xl font-extrabold tracking-tight">{season.name}</h1>
        </div>
        {range && <p className="text-sm text-neutral-500">{range}</p>}
      </header>
      <SeasonSchedule
        seasonId={season.id}
        league={league}
        teams={all}
        teamBase={teamBase}
        gameBase={`/${org.slug}/games`}
        roster={names ?? []}
      >
        {all.length === 0 ? (
          <p className="text-neutral-500">No teams yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {all.map((t) => {
              const roster = (names ?? [])
                .filter((p) => p.team_id === t.id)
                .map((p) => ({ name: `${p.first_name} ${p.last_name}`.trim(), captain: p.is_captain }))
                .sort((a, b) => Number(b.captain) - Number(a.captain) || a.name.localeCompare(b.name));
              return (
                <article key={t.id} className="min-w-0 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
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
                    {roster.length === 0 && (
                      <li className="text-neutral-500">{names ? "No players yet" : "Couldn't load players. Reload the page."}</li>
                    )}
                  </ul>
                </article>
              );
            })}
          </div>
        )}
      </SeasonSchedule>
      <SponsorStrip sponsors={sponsors} />
    </>
  );
}
