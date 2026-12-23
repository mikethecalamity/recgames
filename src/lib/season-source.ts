import "server-only";
import { isUuid } from "./accounts";
import { freshPlayoffs, parsePlayoffs, type PlayoffConfig } from "./games/playoffs";
import type { createClient } from "./supabase/server";
import type { League } from "./types";

type Db = Awaited<ReturnType<typeof createClient>>;

export interface SeasonSource {
  seasonId: string;
  tiebreakers: string[] | null;
  set_format: "fixed" | "best_of" | null;
  sets_per_match: number | null;
  weekdays: number[];
  regular_weeks: number | null;
  /** Its brackets for a new season; null = it follows the league's */
  playoffs: PlayoffConfig | null;
}

export interface SeasonStart {
  id: string;
  name: string;
  /** The heading it's listed under */
  group: string;
}

/** What a season (or template) of this league can start from: templates, the league's seasons, then its other leagues' templates. */
export async function seasonStarts(supabase: Db, league: League): Promise<SeasonStart[]> {
  // Row-level security: another league's templates only show to someone who runs it
  const { data } = await supabase
    .from("seasons")
    .select("*, leagues!inner(name, org_id, sport)") // "*": is_template may not have landed yet
    .eq("leagues.org_id", league.org_id)
    .eq("leagues.sport", league.sport)
    .order("starts_on", { ascending: false })
    .order("name")
    .returns<{ id: string; name: string; league_id: string; is_template?: boolean; leagues: { name: string } }[]>();
  const rows = data ?? [];
  const own = rows.filter((s) => s.league_id === league.id);
  const item = (group: string) => (s: (typeof rows)[number]) => ({ id: s.id, name: s.name, group });
  return [
    ...own.filter((s) => s.is_template).map(item("Templates")),
    ...own.filter((s) => !s.is_template).map(item("Seasons")),
    ...rows
      .filter((s) => s.is_template && s.league_id !== league.id)
      .sort((a, b) => a.leagues.name.localeCompare(b.leagues.name))
      .map((s) => item(`Templates in ${s.leagues.name}`)(s)),
  ];
}

/** The season or template that a new or imported season of this league starts from. The database checks who may copy it. */
export async function seasonSource(supabase: Db, league: League, seasonId: string): Promise<SeasonSource | { error: string }> {
  if (!isUuid(seasonId)) return { error: "Pick a season to start from." };
  const { data } = await supabase
    .from("events")
    .select("league_id, tiebreakers, set_format, sets_per_match, weekdays, regular_weeks, playoffs, leagues!inner(*)")
    .eq("season_id", seasonId)
    .eq("leagues.org_id", league.org_id)
    .maybeSingle<
      Omit<SeasonSource, "playoffs" | "seasonId"> & { league_id: string; playoffs: unknown; leagues: League & { playoffs?: unknown } }
    >();
  if (!data) return { error: "Couldn't read the season to start from. Try again." };
  // From another league, what followed that league comes along as that league has it
  const { leagues: theirs, ...event } = data;
  const far = data.league_id !== league.id ? theirs : null;
  const playoffs = event.playoffs ?? far?.playoffs;
  try {
    return {
      ...event,
      tiebreakers: event.tiebreakers ?? far?.tiebreakers ?? null,
      set_format: event.set_format ?? far?.set_format ?? null,
      sets_per_match: event.sets_per_match ?? far?.sets_per_match ?? null,
      seasonId,
      playoffs: playoffs ? freshPlayoffs(parsePlayoffs(playoffs)) : null,
    };
  } catch {
    return { error: "That season's playoff brackets can't be copied. Open its Playoffs page and save them again." };
  }
}
