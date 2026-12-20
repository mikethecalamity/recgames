/**
 * Who refs a match and who may enter or confirm its score. Pure; the server checks these before saving
 * through save_match_result.
 *
 * Scorecard mode: the league sets the default and each season (event) can override it.
 * Ref assignments: the most specific one wins, match → night on that court → whole night → season on
 * that court → whole season. An assignment with no official means "no ref" at that level.
 */
import type { ScorecardMode } from "../types";

export type { ScorecardMode };

export const SCORECARD_MODES: { value: ScorecardMode; label: string; hint: string }[] = [
  { value: "ref", label: "Ref only", hint: "Each ref gets a texted scorecard link for their matches." },
  { value: "captains", label: "Captains", hint: "Either captain enters; the other captain confirms." },
  { value: "players", label: "All players", hint: "Anyone on either roster enters; someone on the other team confirms." },
];

export function effectiveMode(league: ScorecardMode, event?: ScorecardMode | null): ScorecardMode {
  return event ?? league;
}

export interface RefAssignment {
  /** null = no ref at this level (overrides a less specific assignment) */
  officialId: string | null;
  matchId?: string | null;
  dayId?: string | null;
  courtId?: string | null;
}

export interface RefMatch {
  id: string;
  dayId: string | null;
  courtId: string | null;
}

/** How specific an assignment is for this match: higher wins; -1 if it doesn't cover the match. */
function specificity(a: RefAssignment, m: RefMatch): number {
  if (a.matchId) return a.matchId === m.id ? 4 : -1;
  if (a.dayId && a.dayId !== m.dayId) return -1;
  if (a.courtId && a.courtId !== m.courtId) return -1;
  return (a.dayId ? 2 : 0) + (a.courtId ? 1 : 0);
}

/** The official reffing this match, or null when nobody is (or the most specific rule says no ref). */
export function refFor(m: RefMatch, assignments: RefAssignment[]): string | null {
  let best: RefAssignment | null = null;
  let bestLevel = -1;
  for (const a of assignments) {
    const level = specificity(a, m);
    if (level > bestLevel) {
      best = a;
      bestLevel = level;
    }
  }
  return best?.officialId ?? null;
}

/** An official's matches, in time order, from all of the night's matches. */
export function matchesForRef<M extends RefMatch & { startsAt: string | null }>(
  officialId: string,
  matches: M[],
  assignments: RefAssignment[],
): M[] {
  return matches
    .filter((m) => refFor(m, assignments) === officialId)
    .sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.id.localeCompare(b.id));
}

export type Actor =
  | { kind: "admin" }
  | { kind: "ref"; officialId: string }
  | { kind: "captain"; teamId: string }
  | { kind: "player"; teamId: string };

export type ResultStatus = "none" | "entered" | "confirmed";

export interface EntryMatch {
  home: string | null;
  away: string | null;
  resultStatus: ResultStatus;
  /** Team whose captain or player entered the result waiting to be confirmed */
  enteredByTeam: string | null;
  /** The match's ref (from refFor) */
  ref: string | null;
}

export type EntryDecision = { ok: true; status: "entered" | "confirmed"; enteredByTeam: string | null } | { ok: false; reason: string };

/**
 * What happens when `actor` saves a score:
 * - admins and the match's ref save a final result in any mode,
 * - in Captains or All players mode, someone on one team enters and someone on the other confirms
 *   by saving the same scores (changed scores wait for the first team to confirm instead),
 * - a confirmed result only changes through an admin.
 */
export function decideEntry(mode: ScorecardMode, actor: Actor, m: EntryMatch, changesScore = false): EntryDecision {
  if (actor.kind === "admin") return { ok: true, status: "confirmed", enteredByTeam: null };
  if (actor.kind === "ref") {
    // A ref can fix their own card until the link expires at midnight
    if (m.ref !== actor.officialId) return { ok: false, reason: "This match is on another ref's scorecard." };
    return { ok: true, status: "confirmed", enteredByTeam: null };
  }
  if (actor.teamId !== m.home && actor.teamId !== m.away)
    return { ok: false, reason: "Only the two teams in this match can enter its score." };
  if (mode === "ref") return { ok: false, reason: "The ref enters scores in this league." };
  if (mode === "captains" && actor.kind !== "captain") return { ok: false, reason: "Captains enter scores in this league." };
  if (m.resultStatus === "confirmed") return { ok: false, reason: "This score is confirmed. Ask an admin to change it." };
  if (m.resultStatus === "entered" && m.enteredByTeam && m.enteredByTeam !== actor.teamId && !changesScore) {
    return { ok: true, status: "confirmed", enteredByTeam: m.enteredByTeam };
  }
  return { ok: true, status: "entered", enteredByTeam: actor.teamId };
}
