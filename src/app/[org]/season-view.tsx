import Link from "next/link";
import { cache } from "react";
import { dateRange } from "@/app/[org]/admin/leagues/[league]/seasons/format";
import { publicLeaguePath, publicSeasonPath } from "@/app/paths";
import { Logo, Watermark } from "@/components/logo";
import { PagedList } from "@/components/pager";
import { SponsorStrip } from "@/components/sponsor-strip";
import { loadSponsors, logoPathFor, type SponsorsMode } from "@/lib/sponsors";
import { activeSeasons, findLeague, findSeason } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { divisionKeys } from "@/lib/games/divisions";
import { DivisionButtons } from "./division-buttons";
import { loadDivisions } from "@/lib/divisions";
import { runsLeague, seasonEvent, SeasonSchedule } from "@/app/[org]/season-schedule";
import { disputableSeason } from "./game-dispute";
import { todayIn } from "@/lib/scores";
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
  divisions_on?: boolean;
  cross_division_counts?: boolean;
}

/** A season by addresses (no leagueSlug: at the organization's own address; see findLeague). Row-level security hides private ones; null when it isn't there. */
export const getSeason = cache(async (orgSlug: string, leagueSlug: string | undefined, seasonSlug: string) => {
  const found = await findLeague(orgSlug, leagueSlug);
  if (!found) return null;
  const { org, league, supabase } = found;
  const season = await findSeason<SeasonRow>(supabase, league.id, seasonSlug);
  return season ? { org, league, season } : null;
});

type SeasonItem = Pick<SeasonRow, "slug" | "name" | "starts_on" | "ends_on">;

/** Red like RecDraft's LIVE while the season is on; gray before it starts. Nothing without a start date, or once it's over. */
function SeasonBadge({ season, today }: { season: SeasonItem; today: string }) {
  if (!season.starts_on || (season.ends_on && season.ends_on < today)) return null;
  const on = season.starts_on <= today;
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
        on
          ? "animate-pulse bg-red-600 text-white motion-reduce:animate-none"
          : "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
      }`}
    >
      {on ? "IN SEASON" : "UPCOMING"}
    </span>
  );
}

/** One season to open. `leagueName` when it's listed beside other leagues' seasons; `today` gives an active one its badge. */
function SeasonCard({ href, season, leagueName, today }: { href: string; season: SeasonItem; leagueName?: string; today?: string }) {
  const dates = dateRange(season.starts_on, season.ends_on);
  return (
    <Link
      href={href}
      className="block rounded-xl border border-neutral-200 p-4 transition hover:border-emerald-500 dark:border-neutral-800"
    >
      {leagueName && <span className="block truncate text-sm font-medium text-emerald-700 dark:text-emerald-400">{leagueName}</span>}
      <span className="flex items-center justify-between gap-3">
        <span className="truncate font-semibold">{season.name}</span>
        {today && <SeasonBadge season={season} today={today} />}
      </span>
      {dates && <span className="block text-sm text-neutral-500">{dates}</span>}
    </Link>
  );
}

// Row-level security shows admins private seasons too; these lists show everyone what the public sees

/** Every league's active seasons, one block for each league and season, newest first. For organizations with several leagues. */
export async function ActiveSeasons({ org }: { org: Organization }) {
  const data = await activeSeasons(org);
  if (!data.length) return <p className="text-neutral-500">No seasons yet.</p>;
  return (
    <ul className="space-y-2">
      {data.map((s) => (
        <li key={s.id}>
          <SeasonCard
            href={publicSeasonPath(org.slug, s.leagues, s.slug)}
            season={s}
            leagueName={s.leagues.name}
            today={todayIn(s.leagues.timezone)}
          />
        </li>
      ))}
    </ul>
  );
}

/** A league's seasons, newest first. `beside`: the id of what past seasons sit next to (PagedList). */
export async function SeasonList({ org, league, beside }: { org: Organization; league: League; beside?: string }) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("seasons")
    .select("slug, name, starts_on, ends_on, archived_at")
    .eq("league_id", league.id)
    .eq("is_private", false)
    .order("starts_on", { ascending: false, nullsFirst: true })
    .order("created_at", { ascending: false })
    .returns<(SeasonItem & { archived_at: string | null })[]>();
  if (!data?.length) return <p className="text-neutral-500">No seasons yet.</p>;
  const active = data.filter((s) => !s.archived_at);
  const past = data.filter((s) => s.archived_at);
  const rows = (items: typeof data, today?: string) =>
    items.map((s) => (
      <li key={s.slug}>
        <SeasonCard href={publicSeasonPath(org.slug, league, s.slug)} season={s} today={today} />
      </li>
    ));
  return (
    <div className="space-y-6">
      {active.length > 0 && <ul className="space-y-2">{rows(active, todayIn(league.timezone))}</ul>}
      {past.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Past seasons</h2>
          <PagedList items={rows(past)} beside={beside} />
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

/** `picked`: ?division= from the address, one of divisionKeys; anything else shows them all. */
export async function SeasonView({
  org,
  league,
  season,
  picked,
}: {
  org: Organization;
  league: League;
  season: SeasonRow;
  picked?: string | string[];
}) {
  const supabase = await createClient();

  // Names only: contact details are in a table the public can't read
  const [{ data: teams }, names, sponsors, admin, divisions] = await Promise.all([
    supabase.from("teams").select("id, name, color").eq("season_id", season.id).order("name").returns<TeamRow[]>(),
    publicRoster(supabase, season.id),
    loadSponsors(supabase, org, league, season),
    runsLeague(league.id, org.id),
    loadDivisions(supabase, season),
    // SeasonSchedule's first questions, asked now so it doesn't wait for a round of its own
    seasonEvent(season.id),
    disputableSeason(season.id),
  ]);
  const logo = logoPathFor(org, league, season);
  const keys = divisionKeys(divisions?.list ?? []);
  const division = divisions?.list[keys.indexOf(String(picked ?? "").toLowerCase())] ?? null;
  const every = teams ?? [];
  const all = division ? every.filter((t) => divisions!.of.get(t.id) === division.id) : every;
  const seasonPath = publicSeasonPath(org.slug, league, season.slug);
  const range = dateRange(season.starts_on, season.ends_on);
  const teamBase = `${publicSeasonPath(org.slug, league, season.slug)}/teams`;

  return (
    <>
      <Watermark path={logo} />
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
      {divisions && (
        <DivisionButtons
          path={seasonPath}
          options={divisions.list.map((d, i) => ({ key: keys[i], name: d.name }))}
          current={division ? keys[divisions.list.indexOf(division)] : null}
        />
      )}
      <SeasonSchedule
        seasonId={season.id}
        league={league}
        teams={every}
        divisions={divisions}
        division={division}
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
