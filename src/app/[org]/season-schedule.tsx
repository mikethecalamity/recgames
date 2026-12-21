import type { ReactNode } from "react";
import { describeSource, roundName, type BracketMatch, type Source } from "@/lib/games/brackets";
import { ScrollRow } from "@/components/scroll-row";
import { createClient } from "@/lib/supabase/server";
import type { League } from "@/lib/types";

interface MatchRow {
  id: string;
  day_id: string | null;
  court_id: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  status: "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";
  home_sets: number;
  away_sets: number;
  winner_team_id: string | null;
  bracket_id: string | null;
  bracket_key: string | null;
  part: BracketMatch["part"] | null;
  bracket_round: number | null;
  position: number | null;
  home_source: Source | null;
  away_source: Source | null;
  if_necessary: boolean;
  format: "fixed" | "best_of";
  sets: number;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
}
interface DayRow {
  id: string;
  plays_on: string;
  label: string | null;
  is_playoffs: boolean;
  is_blackout: boolean;
  note: string | null;
}

interface Venue {
  name: string;
  nickname: string | null;
}
/** "CFS Court 1": the venue's nickname (else its name) and the court; a court-less venue is just the nickname/name. */
const place = (v: Venue | null | undefined, court?: string) => [v?.nickname || v?.name, court].filter(Boolean).join(" ");

const STATUS: Partial<Record<MatchRow["status"], string>> = {
  forfeit: "Forfeit",
  postponed: "Postponed",
  cancelled: "Cancelled",
};
const PART: Record<BracketMatch["part"], number> = { winners: 0, losers: 1, final: 2 };

/**
 * The public schedule: venues, each night's games, then (after `children`) the brackets. Plain reads through the
 * session client, so row-level security hides private seasons; no contact info is read.
 */
export async function SeasonSchedule({
  seasonId,
  league,
  teams,
  children,
}: {
  seasonId: string;
  league: League;
  teams: { id: string; name: string }[];
  children?: ReactNode;
}) {
  const supabase = await createClient();
  const { data: event } = await supabase.from("events").select("id").eq("season_id", seasonId).maybeSingle<{ id: string }>();
  if (!event) return <>{children}</>;
  const [{ data: venues }, { data: courts }, { data: days }, { data: matches }, { data: brackets }] = await Promise.all([
    supabase.from("event_venues").select("venue:venues(name, nickname)").eq("event_id", event.id).returns<{ venue: Venue | null }[]>(),
    supabase
      .from("event_courts")
      .select("court:courts(id, name, venue:venues(name, nickname))")
      .eq("event_id", event.id)
      .returns<{ court: { id: string; name: string; venue: Venue | null } | null }[]>(),
    supabase
      .from("event_days")
      .select("id, plays_on, label, is_playoffs, is_blackout, note")
      .eq("event_id", event.id)
      .order("plays_on")
      .returns<DayRow[]>(),
    supabase
      .from("matches")
      .select(
        "id, day_id, court_id, starts_at, home_team_id, away_team_id, status, home_sets, away_sets, winner_team_id, bracket_id, bracket_key, part, bracket_round, position, home_source, away_source, if_necessary, format, sets, match_sets(set_number, home_points, away_points)",
      )
      .eq("event_id", event.id)
      .limit(3000)
      .returns<MatchRow[]>(),
    supabase
      .from("brackets")
      .select("id, key, name")
      .eq("event_id", event.id)
      .order("sort_order")
      .returns<{ id: string; key: string; name: string }[]>(),
  ]);

  const tz = league.timezone;
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const courtName = new Map((courts ?? []).flatMap(({ court }) => (court ? [[court.id, place(court.venue, court.name)] as const] : [])));
  const bracketName = new Map((brackets ?? []).map((b) => [b.key, b.name]));
  const rows = matches ?? [];
  const asMatch = (r: MatchRow): BracketMatch => ({
    key: r.bracket_key!,
    bracket: r.bracket_key!.split(":")[0],
    part: r.part!,
    round: r.bracket_round!,
    position: r.position!,
    home: r.home_source ?? { kind: "bye" },
    away: r.away_source ?? { kind: "bye" },
    format: { kind: r.format, sets: r.sets },
    ...(r.if_necessary && { ifNecessary: true }),
  });
  const bracketRows = rows.filter((r) => r.bracket_key && r.part && r.bracket_round && r.position);
  const everything = bracketRows.map(asMatch);
  const asMatchOf = new Map(bracketRows.map((r) => [r.id, asMatch(r)]));
  const roundsIn = (m: BracketMatch) =>
    Math.max(...everything.filter((x) => x.bracket === m.bracket && x.part === m.part).map((x) => x.round));
  const label = (r: MatchRow) => {
    const m = asMatchOf.get(r.id);
    return m ? `${bracketName.get(m.bracket) ?? "Playoffs"} · ${roundName(m, roundsIn(m))}` : null;
  };
  const side = (id: string | null, s: Source | null) =>
    id ? (teamName.get(id) ?? "Team") : s ? describeSource(s, everything, bracketName) : "To be set";
  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz }) : "Time to be set";
  const dayTitle = (d: string) =>
    new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const scoreOf = (r: MatchRow) => (r.status === "final" || r.status === "forfeit" ? `${r.home_sets}–${r.away_sets}` : null);
  const setScores = (r: MatchRow) =>
    [...r.match_sets]
      .sort((a, b) => a.set_number - b.set_number)
      .map((s) => `${s.home_points}–${s.away_points}`)
      .join(", ");

  const nights = days ?? [];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const nextId = nights.find((d) => d.plays_on >= today)?.id;
  const byDay = Map.groupBy(
    rows.filter((r) => r.day_id),
    (r) => r.day_id!,
  );
  const hasGames = nights.some((d) => !d.is_blackout && byDay.get(d.id)?.length);
  const venueNames = (venues ?? []).flatMap((v) => (v.venue ? [place(v.venue)] : []));

  return (
    <>
      {venueNames.length > 0 && <p className="text-sm text-neutral-500">{venueNames.join(" · ")}</p>}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold">Schedule</h2>
          {hasGames && nextId && (
            <a href="#next-night" className="text-sm text-emerald-700 hover:underline dark:text-emerald-400">
              Jump to next night
            </a>
          )}
        </div>
        {!hasGames && <p className="text-neutral-500">The schedule isn&apos;t out yet.</p>}
        {hasGames &&
          nights.map((d) => {
            const games = (byDay.get(d.id) ?? []).sort(
              (a, b) =>
                (a.starts_at ?? "").localeCompare(b.starts_at ?? "") ||
                (courtName.get(a.court_id ?? "") ?? "").localeCompare(courtName.get(b.court_id ?? "") ?? "", undefined, { numeric: true }),
            );
            if (!d.is_blackout && !games.length) return null;
            return (
              <div key={d.id} id={d.id === nextId ? "next-night" : undefined} className="scroll-mt-4 space-y-2">
                <h3 className="font-semibold">
                  {dayTitle(d.plays_on)}
                  {d.is_playoffs && <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">Playoffs</span>}
                  {d.id === nextId && <span className="ml-2 text-xs font-normal text-emerald-700 dark:text-emerald-400">Next</span>}
                </h3>
                {d.is_blackout ? (
                  <p className="rounded-xl border border-neutral-200 p-3 text-sm text-neutral-500 dark:border-neutral-800">
                    No games{d.note ? `: ${d.note}` : ""}
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                    {games.map((g) => {
                      const score = scoreOf(g);
                      const sets = score ? setScores(g) : "";
                      const note = [label(g), g.if_necessary ? "If needed" : null, STATUS[g.status]].filter(Boolean).join(" · ");
                      return (
                        <li key={g.id} className="space-y-0.5 p-3">
                          <p className="text-xs text-neutral-500">
                            {time(g.starts_at)}
                            {g.court_id && courtName.get(g.court_id) ? ` · ${courtName.get(g.court_id)}` : ""}
                          </p>
                          <p className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0">
                              {side(g.home_team_id, g.home_source)} <span className="text-neutral-500">vs</span>{" "}
                              {side(g.away_team_id, g.away_source)}
                            </span>
                            {score && <span className="shrink-0 font-semibold tabular-nums">{score}</span>}
                          </p>
                          {(note || sets) && <p className="text-xs text-neutral-500">{[note, sets].filter(Boolean).join(" · ")}</p>}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
      </section>
      {children}
      {(brackets ?? []).length > 0 && (
        <section className="space-y-6">
          <h2 className="text-lg font-semibold">Brackets</h2>
          {(brackets ?? []).map((b) => {
            const own = bracketRows.filter((r) => r.bracket_key!.split(":")[0] === b.key);
            const cols = Map.groupBy(
              [...own].sort((a, c) => PART[a.part!] - PART[c.part!] || a.bracket_round! - c.bracket_round! || a.position! - c.position!),
              (r) => `${r.part}-${r.bracket_round}`,
            );
            return (
              <div key={b.id} className="space-y-2">
                <h3 className="font-semibold">{b.name}</h3>
                {own.length === 0 ? (
                  <p className="text-sm text-neutral-500">Not set yet.</p>
                ) : (
                  <ScrollRow className="flex gap-4 overflow-x-auto pb-2">
                    {[...cols.values()].map((col) => {
                      const m = asMatchOf.get(col[0].id)!;
                      return (
                        <div key={col[0].id} className="flex w-52 shrink-0 flex-col justify-around gap-3">
                          <p className="text-xs font-semibold text-neutral-500">{roundName(m, roundsIn(m))}</p>
                          {col.map((g) => (
                            <div key={g.id} className="rounded-lg border border-neutral-200 text-sm dark:border-neutral-800">
                              {(["home", "away"] as const).map((s) => {
                                const id = g[`${s}_team_id`];
                                const won = !!id && g.winner_team_id === id;
                                const score = scoreOf(g);
                                return (
                                  <p
                                    key={s}
                                    className={`flex justify-between gap-2 px-2 py-1 ${s === "away" ? "border-t border-neutral-200 dark:border-neutral-800" : ""} ${won ? "font-semibold" : ""}`}
                                  >
                                    <span className={`truncate ${id ? "" : "text-neutral-500"}`}>{side(id, g[`${s}_source`])}</span>
                                    {score && <span className="tabular-nums">{g[`${s}_sets`]}</span>}
                                  </p>
                                );
                              })}
                              <p className="border-t border-neutral-200 px-2 py-1 text-xs text-neutral-500 dark:border-neutral-800">
                                {g.if_necessary && "If needed · "}
                                {g.starts_at
                                  ? `${new Date(g.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz })}, ${time(g.starts_at)}`
                                  : "Time to be set"}
                              </p>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </ScrollRow>
                )}
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
