/**
 * Set scoring. Volleyball first: a match is a list of sets, each with points for both teams. Single-score
 * sports (soccer, softball…) are one set whose points are the score.
 *
 * Two match formats:
 * - fixed: every set is played and counts (a BVLA regular-season night: 3 sets, ranked by set percentage),
 * - best_of: play until one team has won a majority (playoffs: best of 3, best of 5).
 */

export type FormatKind = "fixed" | "best_of";

export interface MatchFormat {
  kind: FormatKind;
  /** Sets played (fixed) or the most that can be played (best_of) */
  sets: number;
  /** Allow a tied set (single-score sports where a draw stands). Default false. */
  ties?: boolean;
}

export interface SetScore {
  home: number;
  away: number;
}

/** Optional scoring rules, used only for warnings (a ref may record a short or capped set on purpose). */
export interface SetRules {
  /** Points to win a set, e.g. 25 */
  to: number;
  /** Points to win the last possible set: 15, or any of several, e.g. 15 or 25 */
  lastTo?: number[];
  /** Margin needed, e.g. 2 */
  winBy?: number;
  /** Hard cap where the next point wins regardless of margin */
  cap?: number;
}

export type Side = "home" | "away";

export interface MatchSummary {
  homeSets: number;
  awaySets: number;
  homePoints: number;
  awayPoints: number;
  /** null while the match isn't complete, or when a complete fixed match is tied on sets */
  winner: Side | null;
  complete: boolean;
  /** Can't be saved as a result */
  errors: string[];
  /** Saved, but worth a second look */
  warnings: string[];
}

export const setsToWin = (f: MatchFormat) => Math.floor(f.sets / 2) + 1;

export function validFormat(f: MatchFormat): boolean {
  return Number.isInteger(f.sets) && f.sets >= 1 && f.sets <= 9 && (f.kind === "fixed" || f.sets % 2 === 1);
}

export function summarizeSets(sets: SetScore[], format: MatchFormat, rules?: SetRules): MatchSummary {
  const s: MatchSummary = {
    homeSets: 0,
    awaySets: 0,
    homePoints: 0,
    awayPoints: 0,
    winner: null,
    complete: false,
    errors: [],
    warnings: [],
  };
  if (!validFormat(format)) {
    s.errors.push(format.kind === "best_of" ? "Best of needs an odd number of sets." : "A match needs 1 to 9 sets.");
    return s;
  }
  if (sets.length > format.sets) s.errors.push(`This match has at most ${format.sets} set${format.sets === 1 ? "" : "s"}.`);
  const need = setsToWin(format);

  sets.forEach((set, i) => {
    const n = i + 1;
    const label = format.sets === 1 ? "The score" : `Set ${n}`;
    if (![set.home, set.away].every((p) => Number.isInteger(p) && p >= 0)) {
      s.errors.push(`${label} needs whole numbers, 0 or more.`);
      return;
    }
    if (format.kind === "best_of" && (s.homeSets >= need || s.awaySets >= need)) {
      s.errors.push(`Set ${n} was played after the match was already won.`);
    }
    s.homePoints += set.home;
    s.awayPoints += set.away;
    if (set.home === set.away) {
      if (!format.ties) s.errors.push(`${label} can't be a tie.`);
      return;
    }
    if (set.home > set.away) s.homeSets++;
    else s.awaySets++;
    if (rules) {
      const targets = (n === format.sets && format.sets > 1 && rules.lastTo) || [rules.to];
      const warns = targets.map((to) => ruleWarning(set, to, rules));
      const warn = warns.includes(null) ? null : warns[0];
      if (warn) s.warnings.push(`${label}: ${warn}`);
    }
  });

  if (format.kind === "best_of") {
    s.complete = s.homeSets >= need || s.awaySets >= need;
    if (s.complete) s.winner = s.homeSets > s.awaySets ? "home" : "away";
  } else {
    s.complete = sets.length === format.sets;
    if (s.complete && s.homeSets !== s.awaySets) s.winner = s.homeSets > s.awaySets ? "home" : "away";
  }
  if (s.errors.length) {
    s.complete = false;
    s.winner = null;
  }
  return s;
}

function ruleWarning(set: SetScore, to: number, rules: SetRules): string | null {
  const hi = Math.max(set.home, set.away);
  const lo = Math.min(set.home, set.away);
  const by = rules.winBy ?? 1;
  if (rules.cap && hi === rules.cap && hi - lo >= 1) return null;
  if (hi < to) return `the winner has ${hi}, short of ${to}.`;
  if (hi - lo < by) return `won by ${hi - lo}, not ${by}.`;
  if (hi > to && hi - lo > by) return `${hi} points is past ${to} without a close finish.`;
  return null;
}

/** A forfeit as sets: the winner takes every set it needed, the loser none. Points don't count. */
export function forfeitSummary(winner: Side, format: MatchFormat): MatchSummary {
  const won = format.kind === "fixed" ? format.sets : setsToWin(format);
  return {
    homeSets: winner === "home" ? won : 0,
    awaySets: winner === "away" ? won : 0,
    homePoints: 0,
    awayPoints: 0,
    winner,
    complete: true,
    errors: [],
    warnings: [],
  };
}
