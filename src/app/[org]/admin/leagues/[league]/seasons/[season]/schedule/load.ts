import "server-only";
import { buildNights, gameKey, nightOver, readSettings, savedGames, type NightRows, type Setup } from "@/lib/games/season-build";
import { countedMatches, seedStandings } from "@/lib/games/season-playoffs";
import { sportOf } from "@/lib/games/sports";
import { teamsKeptApart } from "@/lib/games/slotting";
import type { League } from "@/lib/types";
import { todayIn } from "@/lib/scores";
import type { Tiebreaker } from "@/lib/games/standings";
import type { createClient } from "@/lib/supabase/server";
import { loadDivisions, type DivisionSeason } from "@/lib/divisions";
import { asCounted, groups } from "@/lib/games/divisions";

type Client = Awaited<ReturnType<typeof createClient>>;

/** The rows, or a throw: a failed read must never look like "nothing there" (saving would delete games). */
function rows<T>({ data, error, count }: { data: unknown; error: { message: string } | null; count?: number | null }): T[] {
  const list = data as T[] | null;
  if (error || !list) throw new Error(`Couldn't read the season: ${error?.message ?? "no data"}`);
  if (count != null && count > list.length) throw new Error("This season has too many rows to edit here.");
  return list;
}

type Match = Parameters<typeof savedGames>[1][number] & { id: string; status: string; result_status: string; match_sets: unknown[] };
/** The same test as save_schedule's */
const hasResult = (m: Match) => m.status !== "scheduled" || m.result_status !== "none" || m.match_sets.length > 0;
const PLAYED: Record<string, string> = { final: "Final", forfeit: "Forfeit", postponed: "Postponed", cancelled: "Cancelled" };

/** Everything the schedule builder needs about one season. Session client: row-level security applies. */
export async function loadSchedule(supabase: Client, league: League, season: DivisionSeason) {
  const seasonId = season.id;
  const event = await supabase
    .from("events")
    .select("*")
    .eq("season_id", seasonId)
    .single<{ id: string; schedule_rules: unknown; schedule_version?: number; tiebreakers: Tiebreaker[] | null }>();
  if (event.error || !event.data) throw new Error("Couldn't read the season.");
  const eid = event.data.id;
  const all = (table: string) => supabase.from(table).select("*", { count: "exact" }).eq("event_id", eid);

  const [teams, days, slots, eventVenues, eventCourts, venues, conflicts, requests, roster, playerRules, matches] = await Promise.all([
    supabase.from("teams").select("id, name", { count: "exact" }).eq("season_id", seasonId).order("name"),
    all("event_days").eq("is_playoffs", false).eq("is_blackout", false).order("plays_on"),
    all("event_slots"),
    all("event_venues"),
    all("event_courts"),
    supabase.from("venues").select("*, courts(*)").eq("org_id", league.org_id),
    all("team_conflicts"),
    all("team_requests"),
    supabase.from("team_players").select("team_id, player_id", { count: "exact" }).eq("season_id", seasonId),
    supabase.from("player_conflicts").select("player_a, player_b", { count: "exact" }).eq("org_id", league.org_id),
    supabase.from("matches").select("*, match_sets(*)", { count: "exact" }).eq("event_id", eid).is("bracket_id", null),
  ]);

  const divisions = await loadDivisions(supabase, season);
  const byTeam = Map.groupBy(rows<{ team_id: string; player_id: string }>(roster), (r) => r.team_id);
  const { apart } = teamsKeptApart(
    [...byTeam].map(([teamId, list]) => ({ teamId, playerIds: list.map((r) => r.player_id) })),
    rows<{ player_a: string; player_b: string }>(playerRules).map((r) => [r.player_a, r.player_b]),
  );
  const kept = rows<{ team_a: string; team_b: string }>(conflicts).map((c): [string, string] => [c.team_a, c.team_b]);
  const fromPlayers = [...apart].map((k) => k.split("|") as [string, string]);
  const setup: Setup = {
    divisions,
    teams: rows<{ id: string; name: string }>(teams).map((t) => ({ id: t.id, name: t.name })),
    nights: buildNights({
      days: rows(days),
      slots: rows(slots),
      eventVenues: rows(eventVenues),
      eventCourts: rows(eventCourts),
      venues: rows<NightRows["venues"][number] & { courts: { sort_order: number }[] }>(venues),
    }),
    apart: [...kept, ...fromPlayers],
    requests: rows<{ team_id: string; kind: "bye" | "early" | "late"; plays_on: string | null; priority: number }>(requests).map((r) => ({
      team: r.team_id,
      kind: r.kind,
      date: r.plays_on,
      priority: r.priority,
    })),
  };

  const stored = (event.data.schedule_rules ?? {}) as Record<string, unknown>;
  const locked = new Set(Array.isArray(stored.locked) ? stored.locked : []);
  const matchRows = rows<Match>(matches);
  const played = new Map(matchRows.flatMap((m) => (hasResult(m) ? [[m.id, PLAYED[m.status] ?? "Score sent in"]] : [])));
  if (played.size) {
    const sport = sportOf(league.sport);
    const standings = (list: { id: string }[]) =>
      seedStandings(
        list,
        countedMatches(asCounted(divisions, matchRows)),
        event.data.tiebreakers ?? (league.tiebreakers as Tiebreaker[]),
        sport.scoring === "sets" ? "sets" : "wins",
        sport.ties,
      );
    setup.underway = {
      today: todayIn(league.timezone),
      ranked: standings(setup.teams),
      ...(divisions && { tables: groups(divisions, setup.teams).map((g) => standings(g.teams)) }),
    };
  }
  const nights = new Map(setup.nights.map((n) => [n.dayId, n]));
  const games = savedGames(setup, matchRows).map((g) => {
    const result = played.get(g.id!);
    const stays = !!result || nightOver(setup, nights.get(g.night)) || g.locked || locked.has(gameKey(g));
    return { ...g, ...(stays && { locked: true }), ...(result && { played: result }) };
  });
  // Read before the games, so it's never newer than they are
  const version = event.data.schedule_version ?? null;
  return {
    eventId: eid,
    version,
    setup,
    settings: readSettings(stored),
    stored,
    games,
    conflicts: kept,
    fromPlayers,
  };
}
