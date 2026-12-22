import { venueLabel } from "@/lib/venue-label";
import { loadSeason } from "../../../load";
import { leagueLobsterCsv, scheduleCsv, type ExportGame } from "@/lib/games/schedule-export";
import type { GameStatus } from "@/lib/games/schedule-import";
import { sportOf } from "@/lib/games/sports";
import { loadLeagueBySlugs } from "@/lib/org-load";

interface Row {
  round: number | null;
  court_id: string | null;
  venue_id?: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  winner_team_id: string | null;
  bracket_id: string | null;
  status: GameStatus;
  sets: number;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
}

/** The rows, or a throw: half a schedule must never pass for the whole one. */
function all<T>({ data, error, count }: { data: unknown; error: { message: string } | null; count: number | null }): T[] {
  const list = data as T[] | null;
  if (error || !list || (count ?? 0) > list.length) throw new Error(`Couldn't read the schedule: ${error?.message ?? "too many rows"}`);
  return list;
}

/** The season's schedule as CSV (?format=lobster for LeagueLobster). League admins only. */
export async function GET(request: Request, { params }: { params: Promise<{ org: string; league: string; season: string }> }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const event = await supabase.from("events").select("id, sets_per_match").eq("season_id", season.id).single<{
    id: string;
    sets_per_match: number | null;
  }>();
  if (event.error) throw new Error("Couldn't read the season.");
  const count = { count: "exact" } as const;
  const [matches, teams, divisions, brackets, venues] = await Promise.all([
    supabase.from("matches").select("*, match_sets(set_number, home_points, away_points)", count).eq("event_id", event.data.id),
    supabase.from("teams").select("id, name, division_id", count).eq("season_id", season.id),
    supabase.from("divisions").select("id, name", count).eq("season_id", season.id),
    supabase.from("brackets").select("id, name", count).eq("event_id", event.data.id),
    supabase.from("venues").select("id, name, nickname, courts(id, name)", count).eq("org_id", org.id),
  ]);

  const team = new Map(all<{ id: string; name: string; division_id: string | null }>(teams).map((t) => [t.id, t]));
  const division = new Map(all<{ id: string; name: string }>(divisions).map((d) => [d.id, d.name]));
  const bracket = new Map(all<{ id: string; name: string }>(brackets).map((b) => [b.id, b.name]));
  const places = all<{ id: string; name: string; nickname: string | null; courts: { id: string; name: string }[] }>(venues);
  const court = new Map(places.flatMap((v) => v.courts.map((c) => [c.id, { venue: venueLabel(v, c.name), court: c.name }] as const)));
  const park = new Map(places.map((v) => [v.id, venueLabel(v)]));
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: league.timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  // A game with no date and time yet is left out: the import can't read one
  const games: ExportGame[] = all<Row>(matches).flatMap((m) => {
    if (!m.starts_at) return [];
    const at = Object.fromEntries(local.formatToParts(new Date(m.starts_at)).map((p) => [p.type, p.value]));
    const home = m.home_team_id ? team.get(m.home_team_id) : undefined;
    const away = m.away_team_id ? team.get(m.away_team_id) : undefined;
    const where = m.court_id ? court.get(m.court_id) : undefined;
    return [
      {
        date: `${at.year}-${at.month}-${at.day}`,
        time: `${at.hour}:${at.minute}`,
        venue: where?.venue ?? park.get(m.venue_id ?? "") ?? "",
        court: where?.court ?? "",
        bracket: m.bracket_id ? (bracket.get(m.bracket_id) ?? "Playoffs") : null,
        home: home?.name ?? "TBD",
        away: away?.name ?? "TBD",
        division: home && home.division_id === away?.division_id ? (division.get(home.division_id ?? "") ?? "") : "",
        status: m.status,
        sets: [...m.match_sets].sort((a, b) => a.set_number - b.set_number).map((s) => ({ home: s.home_points, away: s.away_points })),
        winner: m.winner_team_id ? (m.winner_team_id === m.home_team_id ? "home" : "away") : null,
        week: m.round,
      },
    ];
  });

  const lobster = new URL(request.url).searchParams.get("format") === "lobster";
  const csv = lobster
    ? leagueLobsterCsv(games, league.name)
    : scheduleCsv(games, sportOf(league.sport).scoring, event.data.sets_per_match ?? league.sets_per_match);
  const name = `${season.slug}_schedule${lobster ? "_leaguelobster" : ""}.csv`;
  // BOM so Excel opens it as UTF-8; LeagueLobster gets the plain file
  return new Response(lobster ? csv : `\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
