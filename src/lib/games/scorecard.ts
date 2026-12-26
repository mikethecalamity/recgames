/**
 * The rules for scores (docs/scores.md): who refs a match, who may enter, confirm or dispute its score, who is asked
 * to check one, and what a score may look like. Pure; src/lib/scores.ts applies them before save_match_result.
 *
 * Who enters scores: the league picks any of the roles and each season (event) can override it. Admins always can.
 * Ref assignments: the most specific one wins, match → night on that court → whole night → season on
 * that court → whole season. An assignment with no official means "no ref" at that level.
 */
import { summarizeSets, type MatchFormat, type SetRules, type SetScore, type Side } from "./sets";

export type ScoreRole = "refs" | "coaches" | "captains" | "players";
const ROLES: ScoreRole[] = ["refs", "coaches", "captains", "players"];

/** What the settings offer. Coaches is a legal value but not offered until leagues can have coaches. */
export const SCORE_ENTRY_CHOICES: { value: ScoreRole; label: string; hint: string }[] = [
  { value: "refs", label: "Refs", hint: "The ref's score is final" },
  { value: "captains", label: "Captains", hint: "A captain enters; the other captain checks it" },
  { value: "players", label: "All players", hint: "Anyone on either team enters; the other team checks it" },
];

export const DEFAULT_ENTRY: ScoreRole[] = ["captains"];

export const isScoreEntry = (v: unknown): v is ScoreRole[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => ROLES.includes(x)) && new Set(v).size === v.length;

/** The season's choice, else the league's. */
export const effectiveEntry = (league: unknown, event?: unknown): ScoreRole[] =>
  isScoreEntry(event) ? event : isScoreEntry(league) ? league : DEFAULT_ENTRY;

/** "Refs, captains" */
export function entryLabel(entry: unknown): string {
  const names: Record<ScoreRole, string> = { refs: "refs", coaches: "coaches", captains: "captains", players: "all players" };
  const text = effectiveEntry(entry)
    .map((r) => names[r])
    .join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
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

export type Actor = { kind: "admin" } | { kind: "ref"; officialId: string } | { kind: "coach" | "captain" | "player"; teamId: string };

export type ResultStatus = "none" | "entered" | "confirmed";

export interface EntryMatch {
  home: string | null;
  away: string | null;
  resultStatus: ResultStatus;
  /** Team that entered the result waiting to be checked */
  enteredByTeam: string | null;
  /** The match's ref (from refFor) */
  ref: string | null;
  /** The season is archived */
  archived: boolean;
  /** Scores are open: from OPENS_EARLY before it starts */
  started: boolean;
  /** Cancelled or postponed */
  calledOff: boolean;
  /** A "That's not right" from a personal link is waiting for an admin */
  disputed: boolean;
  /** This person is one of those asked to check the entered score (askedToCheck) */
  asked: boolean;
  /** The confirmed score was last saved from a link, not by an admin, so a ref may change it */
  refCanChange: boolean;
}

/** Whether someone in this role enters scores here. A captain is also one of the players. */
export const roleEnters = (role: "ref" | "coach" | "captain" | "player", entry: ScoreRole[]): boolean => {
  const as: ScoreRole[] =
    role === "ref" ? ["refs"] : role === "coach" ? ["coaches"] : role === "captain" ? ["captains", "players"] : ["players"];
  return as.some((r) => entry.includes(r));
};

/** "confirm" and "dispute" are the answers to "Check this score". */
export type EntryAction = "save" | "confirm" | "dispute";

export type EntryDecision =
  | { ok: true; status: "entered" | "confirmed" | "disputed"; enteredByTeam: string | null }
  | { ok: false; reason: string };

const no = (reason: string): EntryDecision => ({ ok: false, reason });

/** Minutes before a game that its score can be entered (Mike, Dec 23) */
export const OPENS_EARLY = 5;

export function decideEntry(entry: ScoreRole[], actor: Actor, m: EntryMatch, action: EntryAction = "save"): EntryDecision {
  if (m.archived) return no("This season is archived.");
  if (!m.home || !m.away) return no("Both teams aren't known yet.");
  if (actor.kind === "admin") {
    if (action === "dispute") return no("Change the score instead.");
    return { ok: true, status: "confirmed", enteredByTeam: null };
  }
  if (m.calledOff) return no("This game is off. Ask an admin.");
  if (!m.started) return no("This game's score isn't open yet.");
  // A ref enters any game's score: a sub may leave theirs to another ref
  if (actor.kind !== "ref" && actor.teamId !== m.home && actor.teamId !== m.away) return no("Only the two teams in this game can do that.");
  if (m.disputed) return no("An admin is checking this score.");
  if (action === "dispute") {
    if (m.resultStatus === "none") return no("There's no score yet.");
    return { ok: true, status: "disputed", enteredByTeam: m.enteredByTeam };
  }

  if (actor.kind === "ref") {
    if (action === "confirm") return no("A ref's score doesn't need confirming.");
    if (!entry.includes("refs")) return no("Refs don't enter scores here.");
    if (m.resultStatus === "confirmed" && !m.refCanChange) return no("An admin entered this score. Ask an admin to change it.");
    return { ok: true, status: "confirmed", enteredByTeam: null };
  }

  if (m.resultStatus === "confirmed") return no("This score is confirmed. Ask an admin to change it.");
  const theirs = m.resultStatus === "entered" && m.enteredByTeam !== actor.teamId;
  if (action === "confirm") {
    if (m.resultStatus !== "entered") return no("There's no score to check yet.");
    if (!theirs) return no("The other team checks your score.");
    if (!m.asked) return no("Someone else on your team checks this one.");
    return { ok: true, status: "confirmed", enteredByTeam: m.enteredByTeam };
  }
  if (!roleEnters(actor.kind, entry)) return no("Someone else enters scores here.");
  if (theirs) return no("Check their score first: confirm it, or say it's not right.");
  return { ok: true, status: "entered", enteredByTeam: actor.teamId };
}

export type TeamRole = "coach" | "captain" | "player";

/** The role someone entered a score as: captain when captains enter scores here, else one of the players. */
export const entrantRole = (isCaptain: boolean, entry: ScoreRole[]): TeamRole =>
  isCaptain && (entry.includes("captains") || !entry.includes("players")) ? "captain" : "player";

/**
 * Who on the other team is asked to check a score: the same role as whoever entered it; a team with nobody in that
 * role: its captains; no captain: nobody (it stays entered). There are no coaches yet.
 */
export function askedToCheck(role: TeamRole, otherTeam: { playerId: string; isCaptain: boolean }[]): string[] {
  return otherTeam.filter((p) => role === "player" || p.isCaptain).map((p) => p.playerId);
}

/** A score as save_match_result takes it. Clearing is "final" with no sets. */
export interface Score {
  status: "final" | "forfeit" | "cancelled" | "postponed";
  sets: SetScore[];
  forfeit: Side | null;
}

/**
 * Scoring rules to warn about (never to block on): volleyball to 25, a best-of decider to 15, win by 2. In a best of 3 the
 * decider can go to 25 too (Mike, Dec 25).
 */
export const setRulesFor = (sport: string, format: MatchFormat): SetRules | undefined =>
  sport === "volleyball"
    ? { to: 25, winBy: 2, ...(format.kind === "best_of" && { lastTo: format.sets === 3 ? [15, 25] : [15] }) }
    : undefined;

/**
 * Checks a score from the browser against the game's format. `complete` (everyone but an admin) needs a finished
 * game or a forfeit.
 */
export function checkScore(
  raw: unknown,
  format: MatchFormat,
  { complete = false, rules }: { complete?: boolean; rules?: SetRules } = {},
): { score: Score; warnings: string[] } | { error: string } {
  const bad = { error: "That score doesn't look right." };
  const { status, sets, forfeit } = (raw ?? {}) as Partial<Record<keyof Score, unknown>>;
  if (status === "forfeit") {
    if (forfeit !== "home" && forfeit !== "away") return { error: "Say which team wins the forfeit." };
    return { score: { status, sets: [], forfeit }, warnings: [] };
  }
  if (status === "cancelled" || status === "postponed") {
    return complete ? bad : { score: { status, sets: [], forfeit: null }, warnings: [] };
  }
  if (status !== "final" || !Array.isArray(sets) || sets.length > 9) return bad;
  const clean: SetScore[] = [];
  for (const s of sets) {
    const { home, away } = (s ?? {}) as Partial<SetScore>;
    if (![home, away].every((p) => Number.isInteger(p) && p! >= 0 && p! <= 999)) return { error: "Each set needs both scores." };
    clean.push({ home: home!, away: away! });
  }
  const summary = summarizeSets(clean, format, rules);
  if (summary.errors.length) return { error: summary.errors[0] };
  if (complete && !summary.complete) return { error: "Enter every set of the game." };
  return { score: { status, sets: clean, forfeit: null }, warnings: summary.warnings };
}

/**
 * The order of the nights on the Scores page: the latest night still missing a score first, then the other played
 * nights (latest first), then what's coming.
 */
export function orderNights<N extends { date: string | null; unscored: number }>(nights: N[], today: string): N[] {
  const rank = (n: N) => (n.date === null || n.date > today ? 2 : n.unscored ? 0 : 1);
  return [...nights].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? 1 : -1) * (a.date ?? "9999").localeCompare(b.date ?? "9999"));
}
