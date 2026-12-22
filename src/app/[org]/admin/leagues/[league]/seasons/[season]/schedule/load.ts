import "server-only";
import { buildNights, gameKey, readSettings, savedGames, type NightRows, type Setup } from "@/lib/games/season-build";
import { teamsKeptApart } from "@/lib/games/slotting";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** The rows, or a throw: a failed read must never look like "nothing there" (saving would delete games). */
function rows<T>({ data, error, count }: { data: unknown; error: { message: string } | null; count?: number | null }): T[] {
  const list = data as T[] | null;
  if (error || !list) throw new Error(`Couldn't read the season: ${error?.message ?? "no data"}`);
  if (count != null && count > list.length) throw new Error("This season has too many rows to edit here.");
  return list;
}

/** Everything the schedule builder needs about one season. Session client: row-level security applies. */
export async function loadSchedule(supabase: Client, orgId: string, seasonId: string) {
  const event = await supabase
    .from("events")
    .select("*")
    .eq("season_id", seasonId)
    .single<{ id: string; schedule_rules: unknown; schedule_version?: number }>();
  if (event.error || !event.data) throw new Error("Couldn't read the season.");
  const eid = event.data.id;
  const all = (table: string) => supabase.from(table).select("*", { count: "exact" }).eq("event_id", eid);

  const [teams, divisions, days, slots, eventVenues, eventCourts, venues, conflicts, requests, roster, playerRules, matches, results] =
    await Promise.all([
      supabase
        .from("teams")
        .select("id, name, division_id", { count: "exact" })
        .eq("season_id", seasonId)
        .order("sort_order")
        .order("name"),
      supabase.from("divisions").select("id").eq("season_id", seasonId),
      all("event_days").eq("is_playoffs", false).eq("is_blackout", false).order("plays_on"),
      all("event_slots"),
      all("event_venues"),
      all("event_courts"),
      supabase.from("venues").select("*, courts(*)").eq("org_id", orgId),
      all("team_conflicts"),
      all("team_requests"),
      supabase.from("team_players").select("team_id, player_id", { count: "exact" }).eq("season_id", seasonId),
      supabase.from("player_conflicts").select("player_a, player_b", { count: "exact" }).eq("org_id", orgId),
      all("matches").is("bracket_id", null),
      supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eid)
        .is("bracket_id", null)
        .or("status.neq.scheduled,result_status.neq.none"),
    ]);
  if (results.error || results.count === null) throw new Error("Couldn't check for results.");

  const byTeam = Map.groupBy(rows<{ team_id: string; player_id: string }>(roster), (r) => r.team_id);
  const { apart } = teamsKeptApart(
    [...byTeam].map(([teamId, list]) => ({ teamId, playerIds: list.map((r) => r.player_id) })),
    rows<{ player_a: string; player_b: string }>(playerRules).map((r) => [r.player_a, r.player_b]),
  );
  const kept = rows<{ team_a: string; team_b: string }>(conflicts).map((c): [string, string] => [c.team_a, c.team_b]);
  const fromPlayers = [...apart].map((k) => k.split("|") as [string, string]);
  const setup: Setup = {
    teams: rows<{ id: string; name: string; division_id: string | null }>(teams).map((t) => ({
      id: t.id,
      name: t.name,
      division: t.division_id,
    })),
    hasDivisions: rows(divisions).length > 0,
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
  const games = savedGames(setup, rows(matches)).map((g) => (locked.has(gameKey(g)) ? { ...g, locked: true } : g));
  // Read before the games, so it's never newer than they are
  const version = event.data.schedule_version ?? null;
  return {
    eventId: eid,
    version,
    setup,
    settings: readSettings(stored),
    stored,
    games,
    hasResults: results.count > 0,
    conflicts: kept,
    fromPlayers,
  };
}
