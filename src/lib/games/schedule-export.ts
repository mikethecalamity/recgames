/** A season's schedule as CSV: our own import's format (schedule-import.ts reads it back), and LeagueLobster's. Pure. */
import { toCsv } from "../csv";
import type { GameStatus } from "./schedule-import";
import type { SetScore, Side } from "./sets";

export interface ExportGame {
  /** YYYY-MM-DD and 24-hour HH:MM where the league plays */
  date: string;
  time: string;
  /** "RP Court 1" */
  venue: string;
  /** The place to play alone: LeagueLobster's venue */
  court: string;
  /** The playoff bracket's name; null = regular season */
  bracket: string | null;
  home: string;
  away: string;
  division: string;
  status: GameStatus;
  sets: SetScore[];
  /** For forfeits and for games where only the winner is known */
  winner: Side | null;
  week: number | null;
}

const byTime = (a: ExportGame, b: ExportGame) =>
  a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.venue.localeCompare(b.venue, undefined, { numeric: true });

export function scheduleCsv(games: ExportGame[], scoring: "sets" | "score", setCount: number): string {
  const n = Math.max(1, setCount, ...games.map((g) => g.sets.length));
  const scoreHeads = scoring === "sets" ? Array.from({ length: n }, (_, i) => `Set ${i + 1}`) : ["Home score", "Away score"];
  return toCsv([
    ["Date", "Time", "Venue", "Type", "Home", "Away", "Division", "Status", ...scoreHeads],
    ...[...games].sort(byTime).map((g) => {
      // A playoff winner with no points is written 1-0, as the import reads it
      const sets =
        g.status === "final" && !g.sets.length && g.winner ? [{ home: +(g.winner === "home"), away: +(g.winner === "away") }] : g.sets;
      const status =
        g.status === "forfeit"
          ? `${g.winner === "home" ? "Away" : "Home"} forfeit`
          : { scheduled: "", final: "Final", cancelled: "Cancelled", postponed: "Postponed" }[g.status];
      const scores =
        scoring === "sets" ? scoreHeads.map((_, i) => (sets[i] ? `${sets[i].home}-${sets[i].away}` : "")) : [sets[0]?.home, sets[0]?.away];
      return [g.date, g.time, g.venue, g.bracket ?? "Match", g.home, g.away, g.division, status, ...scores];
    }),
  ]);
}

/** docs/bvla-scheduler/bvla_schedule_playbook.md, "CSV format for LeagueLobster": regular-season games. */
export function leagueLobsterCsv(games: ExportGame[], defaultDivision: string): string {
  return toCsv([
    ["Date", "Time", "Venue", "Home", "Away", "Week", "Division"],
    ...games
      .filter((g) => !g.bracket && g.status !== "cancelled")
      .sort((a, b) => (a.week ?? 0) - (b.week ?? 0) || byTime(a, b))
      .map((g) => {
        const [y, m, d] = g.date.split("-");
        return [`${m}/${d}/${y}`, `${g.time}:00`, g.court || g.venue, g.home, g.away, g.week, g.division || defaultDivision];
      }),
  ]);
}
