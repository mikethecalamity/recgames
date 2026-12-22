/**
 * Flags problems in a schedule as admins drag games around: double-booked courts and teams, teams kept
 * apart playing at the same time, games on blackout dates, and rematches in back-to-back weeks. Pure.
 */
import { pairKey } from "./slotting";

export interface CheckMatch {
  id: string;
  /** Regular-season week; null for playoff games */
  round: number | null;
  /** Play date "YYYY-MM-DD" */
  date: string | null;
  /** Start time, comparable as text ("19:00", or a full timestamp); null if not set yet */
  time: string | null;
  court: string | null;
  home: string | null;
  away: string | null;
}

export type IssueKind =
  | "court_double_booked"
  | "team_double_booked"
  | "team_twice_in_round"
  | "kept_apart"
  | "blackout"
  | "back_to_back_rematch";

export interface ScheduleIssue {
  kind: IssueKind;
  /** Errors must be fixed; warnings are allowed but worth a look */
  level: "error" | "warning";
  matchIds: string[];
  /** Teams involved, if any */
  teams: string[];
}

export interface CheckContext {
  blackouts?: string[];
  /** Team pairs kept apart (pairKey) */
  apart?: Set<string>;
}

const teamsOf = (m: CheckMatch) => [m.home, m.away].filter((t): t is string => !!t);

function groupBy<T>(items: T[], key: (t: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (k === null) continue;
    const list = out.get(k);
    if (list) list.push(it);
    else out.set(k, [it]);
  }
  return out;
}

export function checkSchedule(matches: CheckMatch[], ctx: CheckContext = {}): ScheduleIssue[] {
  const issues: ScheduleIssue[] = [];
  const blackouts = new Set(ctx.blackouts ?? []);
  const apart = ctx.apart ?? new Set<string>();

  const at = (m: CheckMatch) => (m.date && m.time ? `${m.date} ${m.time}` : null);

  // Same court, same time
  for (const [, list] of groupBy(matches, (m) => (at(m) && m.court ? `${at(m)}|${m.court}` : null))) {
    if (list.length > 1) issues.push({ kind: "court_double_booked", level: "error", matchIds: list.map((m) => m.id), teams: [] });
  }

  // Same team twice at the same time, and teams kept apart at the same time
  for (const [, list] of groupBy(matches, at)) {
    const byTeam = new Map<string, string[]>();
    for (const m of list) for (const t of teamsOf(m)) byTeam.set(t, [...(byTeam.get(t) ?? []), m.id]);
    for (const [team, ids] of byTeam) {
      if (ids.length > 1) issues.push({ kind: "team_double_booked", level: "error", matchIds: ids, teams: [team] });
    }
    for (let i = 0; i < list.length; i++) {
      // Kept-apart teams may play each other: only two different games at once clash
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        for (const [x, y] of teamsOf(a).flatMap((x) => teamsOf(b).map((y) => [x, y]))) {
          if (apart.has(pairKey(x, y))) {
            issues.push({ kind: "kept_apart", level: "warning", matchIds: [a.id, b.id], teams: [x, y].sort() });
          }
        }
      }
    }
  }

  // A team playing more than once in a week
  for (const [, list] of groupBy(matches, (m) => (m.round === null ? null : String(m.round)))) {
    const byTeam = new Map<string, string[]>();
    for (const m of list) for (const t of teamsOf(m)) byTeam.set(t, [...(byTeam.get(t) ?? []), m.id]);
    for (const [team, ids] of byTeam) {
      // Already reported if the two games are at the same time
      const sameTime = new Set(list.filter((m) => ids.includes(m.id)).map(at)).size < ids.length;
      if (ids.length > 1 && !sameTime) issues.push({ kind: "team_twice_in_round", level: "warning", matchIds: ids, teams: [team] });
    }
  }

  for (const m of matches) {
    if (m.date && blackouts.has(m.date)) issues.push({ kind: "blackout", level: "error", matchIds: [m.id], teams: [] });
  }

  // The same two teams in back-to-back weeks
  const byPair = groupBy(matches, (m) => (m.home && m.away && m.round !== null ? pairKey(m.home, m.away) : null));
  for (const [key, list] of byPair) {
    const sorted = [...list].sort((a, b) => a.round! - b.round!);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].round! - sorted[i - 1].round! === 1) {
        issues.push({ kind: "back_to_back_rematch", level: "warning", matchIds: [sorted[i - 1].id, sorted[i].id], teams: key.split("|") });
      }
    }
  }
  return issues;
}

/** Short, plain description of an issue for the schedule builder. `name` turns a team id into its name. */
export function describeIssue(issue: ScheduleIssue, name: (team: string) => string = (t) => t): string {
  const [a, b] = issue.teams.map(name);
  switch (issue.kind) {
    case "court_double_booked":
      return "Two games at the same venue at the same time.";
    case "team_double_booked":
      return `${a} is in two games at the same time.`;
    case "team_twice_in_round":
      return `${a} plays twice this week.`;
    case "kept_apart":
      return `${a} and ${b} play at the same time, but have players who can't.`;
    case "blackout":
      return "This game is on a blackout date.";
    case "back_to_back_rematch":
      return `${a} and ${b} play each other in back-to-back weeks.`;
  }
}
