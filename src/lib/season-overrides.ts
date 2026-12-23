import { columnsFor, sportOf, tiebreakersFor } from "./games/sports";
import { isScoreEntry, type ScoreRole } from "./games/scorecard";
import {
  isLead,
  isLinkDays,
  isRemind,
  isPlayoffRefs,
  isRefCards,
  isSendBy,
  type PlayoffRefs,
  type RefCards,
  type SendBy,
} from "./games/scorecard-send";

/** A season's own rules. A key left out stays as it is; null means "same as the league". */
export interface SeasonOverrides {
  score_entry?: ScoreRole[] | null;
  scorecard_lead?: number | null;
  scorecard_remind?: number | null;
  scorecard_refs?: RefCards | null;
  scorecard_playoffs?: PlayoffRefs | null;
  scorecard_days?: number | null;
  scorecard_channel?: SendBy | null;
  /** The season's sending switch: not an override, so never null */
  scorecards_auto?: boolean;
  /** Captains' names on the public schedule: the season's alone too */
  show_captains?: boolean;
  tiebreakers?: string[] | null;
  standings_columns?: string[] | null;
  set_format?: "fixed" | "best_of" | null;
  sets_per_match?: number | null;
}
type Rules = { set_format: "fixed" | "best_of" | null; sets_per_match: number | null };

const KEYS = [
  "score_entry",
  "scorecard_lead",
  "scorecard_remind",
  "scorecard_refs",
  "scorecard_playoffs",
  "scorecard_days",
  "scorecard_channel",
  "scorecards_auto",
  "show_captains",
  "tiebreakers",
  "standings_columns",
  "set_format",
  "sets_per_match",
] as const;

/** At least one, each from `allowed`, none twice. */
const isPickList = (v: unknown, allowed: string[]) =>
  Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && allowed.includes(x)) && new Set(v).size === v.length;

/**
 * Checks an overrides patch from the browser and returns only the known keys, ready for `events.update`.
 * `league` supplies the sport (which tiebreakers exist) and the league's match format; `current` is what the season
 * has now, so a change to one of "best of" / sets is checked against the other.
 */
export function checkSeasonOverrides(
  input: unknown,
  league: Rules & { sport: string },
  current: Rules,
): { patch: SeasonOverrides } | { error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Couldn't save that." };
  const raw = input as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const k of KEYS) if (k in raw) patch[k] = raw[k] === undefined ? null : raw[k];

  if (patch.score_entry != null && !isScoreEntry(patch.score_entry)) {
    return { error: "Pick who can enter scores." };
  }
  if (patch.scorecard_lead != null && !isLead(patch.scorecard_lead)) return { error: "Pick when scorecards go out." };
  if (patch.scorecard_remind != null && !isRemind(patch.scorecard_remind)) return { error: "Pick when to remind them." };
  if (patch.scorecard_refs != null && !isRefCards(patch.scorecard_refs)) return { error: "Pick what refs get." };
  if (patch.scorecard_playoffs != null && !isPlayoffRefs(patch.scorecard_playoffs)) return { error: "Pick which refs get the playoffs." };
  if (patch.scorecard_days != null && !isLinkDays(patch.scorecard_days)) return { error: "The link can work for 1 to 30 days." };
  if (patch.scorecard_channel != null && !isSendBy(patch.scorecard_channel)) return { error: "Pick how scorecards are sent." };
  for (const k of ["scorecards_auto", "show_captains"])
    if (k in patch && typeof patch[k] !== "boolean") return { error: "Couldn't save that." };
  const sport = sportOf(league.sport);
  if (patch.tiebreakers != null && !isPickList(patch.tiebreakers, tiebreakersFor(sport))) {
    return { error: "Those tiebreakers aren't valid." };
  }
  if (patch.standings_columns != null && !isPickList(patch.standings_columns, columnsFor(sport))) {
    return { error: "Those standings columns aren't valid." };
  }
  if (patch.set_format != null && patch.set_format !== "fixed" && patch.set_format !== "best_of") return { error: "Pick a set format." };
  if (patch.sets_per_match != null) {
    const n = patch.sets_per_match;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 9) return { error: "Sets per match must be between 1 and 9." };
  }
  const format = ("set_format" in patch ? patch.set_format : current.set_format) ?? league.set_format;
  const sets = ("sets_per_match" in patch ? patch.sets_per_match : current.sets_per_match) ?? league.sets_per_match;
  if ((patch.set_format != null || patch.sets_per_match != null) && format === "best_of" && (sets as number) % 2 === 0) {
    return { error: "Best of needs an odd number." };
  }
  return { patch: patch as SeasonOverrides };
}
