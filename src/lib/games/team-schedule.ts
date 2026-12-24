import { secondFinal, type Source } from "./brackets";

/** What a team's public page and calendar feed show. Pure. */

/** The one place a public name is written out. */
export const publicName = (p: { first_name: string; last_name: string }) => `${p.first_name} ${p.last_name}`.trim();

export const DEFAULT_MINUTES = 60;

/**
 * How long a match lasts: a playoff bracket's minutes per set times its sets, else the gap between the season's time
 * slots, else an hour. `playoffs` is the stored settings document, read defensively.
 */
export function matchMinutes(
  slots: { starts_at: string; weekday?: number | null }[],
  playoffs: unknown,
  bracketKey: string | null,
  sets: number,
): number {
  if (bracketKey && Array.isArray(playoffs)) {
    const list = playoffs as { key?: string; schedule?: { minutesPerSet?: unknown } }[];
    const by = (key: string) => list.find((b) => b?.key === key);
    // A division's own bracket ("finals-d2") is in the setup as "finals"
    const per = (by(bracketKey) ?? by(bracketKey.replace(/-d\d+$/, "")))?.schedule?.minutesPerSet;
    if (typeof per === "number" && per > 0) return per * sets;
  }
  const gaps = [...Map.groupBy(slots, (s) => s.weekday ?? -1).values()].flatMap((list) => {
    const at = list.map((s) => Number(s.starts_at.slice(0, 2)) * 60 + Number(s.starts_at.slice(3, 5))).sort((a, b) => a - b);
    return at.slice(1).map((t, i) => t - at[i]);
  });
  const gap = Math.min(...gaps.filter((g) => g >= 20 && g <= 240));
  return Number.isFinite(gap) ? gap : DEFAULT_MINUTES;
}

/** A playoff game as playoffNights needs it. */
export interface NightGame {
  bracket_key: string | null;
  day_id: string | null;
  starts_at: string | null;
  status: string;
  home_team_id: string | null;
  away_team_id: string | null;
  winner_team_id: string | null;
  home_source: Source | null;
  away_source: Source | null;
  if_necessary?: boolean | null;
  sets: number;
}

/**
 * The playoff nights a team may still play on but has no game for yet: one per night, however many brackets share it.
 * From the night's first game to the end of its last (`minutes` is a game's length); no start when no game has a time.
 * A team without a seed may still get any open one (of its own `division`, by position), so its nights stay until every
 * seed is filled.
 */
export function playoffNights<T extends NightGame>(games: T[], team: string, minutes: (g: T) => number, division?: number) {
  const real = games.filter((g) => g.status !== "cancelled" && secondFinal(g, games) !== "no");
  const byKey = new Map(games.map((g) => [g.bracket_key, g]));
  const sides = (g: T) => [
    { id: g.home_team_id, source: g.home_source },
    { id: g.away_team_id, source: g.away_source },
  ];
  // Once it has its seed, the other seeds aren't its own
  const seeded = games.some((g) => sides(g).some((s) => s.id === team && s.source?.kind === "seed"));
  /** Whether the team may still come out of a side nobody is in yet */
  const mayFill = (side: ReturnType<typeof sides>[number], seen: Set<T>): boolean => {
    if (side.id) return side.id === team;
    if (!side.source) return !seeded;
    if (side.source.kind === "seed")
      return !seeded && (side.source.division === undefined || division === undefined || side.source.division === division);
    if (side.source.kind === "team") return side.source.team === team;
    if (side.source.kind === "bye") return false;
    const from = byKey.get(side.source.match);
    if (!from) return false;
    if (from.winner_team_id)
      return (from.winner_team_id === team) === (side.source.kind === "winner") && sides(from).some((s) => s.id === team);
    if (seen.has(from)) return false;
    seen.add(from);
    return sides(from).some((s) => mayFill(s, seen));
  };
  return [...Map.groupBy(real, (g) => g.day_id)].flatMap(([day, night]) => {
    if (!day || games.some((g) => g.day_id === day && (g.home_team_id === team || g.away_team_id === team))) return [];
    if (!night.some((g) => sides(g).some((s) => !s.id && mayFill(s, new Set())))) return [];
    const timed = night
      .filter((g) => g.starts_at)
      .map((g) => ({ from: Date.parse(g.starts_at!), to: Date.parse(g.starts_at!) + minutes(g) * 60_000 }));
    const from = Math.min(...timed.map((t) => t.from));
    return [
      {
        day,
        games: night,
        startsAt: timed.length ? new Date(from).toISOString() : null,
        minutes: timed.length ? (Math.max(...timed.map((t) => t.to)) - from) / 60_000 : 0,
        brackets: [...new Set(night.map((g) => g.bracket_key!.split(":")[0]))],
      },
    ];
  });
}
