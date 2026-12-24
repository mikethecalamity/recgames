/**
 * Standings and tiebreakers. Pure, and worked out from the match results every time rather than stored, so
 * a corrected score or a changed tiebreaker order can never leave a stale table behind.
 *
 * The ranking is the league's ordered list of criteria. BVLA's: set percentage, then head-to-head, then
 * point percentage. Teams level on one criterion go to the next. When a criterion splits a tied group,
 * each smaller group starts over from the first criterion, so head-to-head is always worked out among
 * exactly the teams still tied.
 */
import { forfeitSummary, summarizeSets, type MatchFormat, type SetScore, type Side } from "./sets";

export const TIEBREAKERS = [
  "set_pct",
  "match_pct",
  "head_to_head",
  "point_pct",
  "point_diff",
  "sets_won",
  "standings_points",
  "points_for",
] as const;
export type Tiebreaker = (typeof TIEBREAKERS)[number];

export const TIEBREAKER_LABELS: Record<Tiebreaker, string> = {
  set_pct: "Set win %",
  match_pct: "Match win %",
  head_to_head: "Head-to-head",
  point_pct: "Point percentage",
  point_diff: "Point difference",
  sets_won: "Sets won",
  standings_points: "Standings points",
  points_for: "Points scored",
};

/** Columns a standings table can show; a league picks which, and their order */
export const STANDINGS_COLUMNS = [
  "played",
  "match_wins",
  "match_losses",
  "ties",
  "match_pct",
  "set_wins",
  "set_losses",
  "set_pct",
  "points_for",
  "points_against",
  "point_diff",
  "point_pct",
  "standings_points",
] as const;
export type StandingsColumn = (typeof STANDINGS_COLUMNS)[number];

export const DEFAULT_TIEBREAKERS: Tiebreaker[] = ["set_pct", "head_to_head", "point_pct"];

export interface StandingsMatch {
  home: string;
  away: string;
  status: "final" | "forfeit";
  format: MatchFormat;
  sets: SetScore[];
  /** For forfeits: the team that wins */
  forfeitWinner?: Side;
}

export interface Totals {
  played: number;
  wins: number;
  losses: number;
  ties: number;
  setsWon: number;
  setsLost: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface StandingRow extends Totals {
  team: string;
  /** 1-based; teams still level after every tiebreaker share a rank */
  rank: number;
  setPct: number;
  matchPct: number;
  pointPct: number;
  /** Still level with a neighbor after every tiebreaker */
  tied: boolean;
  /** The criterion that put this team above the next one down (null for the last team or a tie) */
  decidedBy: Tiebreaker | null;
}

const zero = (): Totals => ({ played: 0, wins: 0, losses: 0, ties: 0, setsWon: 0, setsLost: 0, pointsFor: 0, pointsAgainst: 0 });

const pct = (a: number, b: number) => (a + b === 0 ? 0 : a / (a + b));

/** Each counted match as (home, away, summary). Incomplete or invalid results don't count. */
function counted(matches: StandingsMatch[]) {
  return matches.flatMap((m) => {
    const s = m.status === "forfeit" && m.forfeitWinner ? forfeitSummary(m.forfeitWinner, m.format) : summarizeSets(m.sets, m.format);
    return s.complete ? [{ m, s }] : [];
  });
}

function add(t: Totals, sets: number, setsAgainst: number, points: number, pointsAgainst: number, result: "wins" | "losses" | "ties") {
  t.played++;
  t.setsWon += sets;
  t.setsLost += setsAgainst;
  t.pointsFor += points;
  t.pointsAgainst += pointsAgainst;
  t[result]++;
}

function totalsFor(teams: string[], matches: ReturnType<typeof counted>): Map<string, Totals> {
  const t = new Map(teams.map((id) => [id, zero()]));
  for (const { m, s } of matches) {
    const h = t.get(m.home);
    const a = t.get(m.away);
    // Either can be from outside this table (another division): the game counts for the one in it
    if (h)
      add(h, s.homeSets, s.awaySets, s.homePoints, s.awayPoints, s.winner === "home" ? "wins" : s.winner === "away" ? "losses" : "ties");
    if (a)
      add(a, s.awaySets, s.homeSets, s.awayPoints, s.homePoints, s.winner === "away" ? "wins" : s.winner === "home" ? "losses" : "ties");
  }
  return t;
}

/**
 * How head-to-head compares the tied teams, in the games among them: set percentage (sports scored by sets) or
 * win percentage (one final score per game).
 */
export type HeadToHead = "sets" | "wins";

function value(c: Tiebreaker, t: Totals, headToHead: HeadToHead): number {
  switch (c) {
    case "head_to_head":
      return headToHead === "sets" ? pct(t.setsWon, t.setsLost) : value("match_pct", t, headToHead);
    case "set_pct":
      return pct(t.setsWon, t.setsLost);
    case "match_pct":
      return t.played ? (t.wins + t.ties / 2) / t.played : 0;
    case "point_pct":
      return pct(t.pointsFor, t.pointsAgainst);
    case "point_diff":
      return t.pointsFor - t.pointsAgainst;
    case "sets_won":
      return t.setsWon;
    case "standings_points":
      return standingsPoints(t);
    case "points_for":
      return t.pointsFor;
  }
}

/** Rounded so 2/3 and 4/6 compare equal */
const key = (v: number) => Math.round(v * 1e9);

export function standings(
  teams: string[],
  matches: StandingsMatch[],
  order: Tiebreaker[] = DEFAULT_TIEBREAKERS,
  headToHead: HeadToHead = "sets",
): StandingRow[] {
  const games = counted(matches);
  const totals = totalsFor(teams, games);
  const decided = new Map<string, Tiebreaker | null>();
  const tiedWith = new Map<string, string[]>();

  /** Orders a group of teams that are level on everything before criterion `from`. */
  const rank = (group: string[], from: number): string[] => {
    if (group.length <= 1) return group;
    for (let i = from; i < order.length; i++) {
      const c = order[i];
      const vals =
        c === "head_to_head"
          ? totalsFor(
              group,
              games.filter(({ m }) => group.includes(m.home) && group.includes(m.away)),
            )
          : totals;
      const buckets = new Map<number, string[]>();
      for (const team of group) {
        const k = key(value(c, vals.get(team)!, headToHead));
        buckets.set(k, [...(buckets.get(k) ?? []), team]);
      }
      if (buckets.size === 1) continue;
      const parts = [...buckets.entries()].sort((a, b) => b[0] - a[0]).map(([, ts]) => rank(ts, 0));
      // The last team of each part was separated from the next part by this criterion
      parts.slice(0, -1).forEach((p) => decided.set(p[p.length - 1], c));
      return parts.flat();
    }
    // Level on everything (or nothing played yet): a true tie, in the order the teams were given, which is by name
    const listed = teams.filter((t) => group.includes(t));
    for (const team of listed) tiedWith.set(team, listed);
    return listed;
  };

  const ordered = rank([...teams], 0);
  const rows: StandingRow[] = [];
  ordered.forEach((team, i) => {
    const t = totals.get(team)!;
    const prev = rows[i - 1];
    const tiedWithPrev = !!prev && tiedWith.get(team)?.includes(prev.team);
    rows.push({
      ...t,
      team,
      rank: tiedWithPrev ? prev.rank : i + 1,
      setPct: pct(t.setsWon, t.setsLost),
      matchPct: value("match_pct", t, headToHead),
      pointPct: pct(t.pointsFor, t.pointsAgainst),
      tied: (tiedWith.get(team)?.length ?? 0) > 1,
      decidedBy: decided.get(team) ?? null,
    });
  });
  return rows;
}

/** 3 for a win, 1 for a tie */
const standingsPoints = (t: Totals) => 3 * t.wins + t.ties;

/** What one cell of the table shows */
export function columnValue(column: StandingsColumn, r: StandingRow): string {
  const diff = r.pointsFor - r.pointsAgainst;
  switch (column) {
    case "played":
      return String(r.played);
    case "match_wins":
      return String(r.wins);
    case "match_losses":
      return String(r.losses);
    case "ties":
      return String(r.ties);
    case "match_pct":
      return formatPct(r.matchPct);
    case "set_wins":
      return String(r.setsWon);
    case "set_losses":
      return String(r.setsLost);
    case "set_pct":
      return formatPct(r.setPct);
    case "points_for":
      return String(r.pointsFor);
    case "points_against":
      return String(r.pointsAgainst);
    case "point_diff":
      return diff > 0 ? `+${diff}` : String(diff);
    case "point_pct":
      return formatPct(r.pointPct);
    case "standings_points":
      return String(standingsPoints(r));
  }
}

/** "Set %" style: three decimals without the leading zero, like a batting average (.667, 1.000). */
export function formatPct(v: number): string {
  return v >= 1 ? "1.000" : v.toFixed(3).replace(/^0/, "");
}

/** "3-win streak" or "2-loss streak" from a team's results, oldest first. Null under two in a row; a tie ends one. */
export function streakText(results: ("W" | "L" | "T")[]): string | null {
  const last = results.at(-1);
  if (!last || last === "T") return null;
  const n = results.length - 1 - results.findLastIndex((r) => r !== last);
  return n < 2 ? null : `${n}-${last === "W" ? "win" : "loss"} streak`;
}
