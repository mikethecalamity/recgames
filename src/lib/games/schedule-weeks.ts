/** The public schedule's weeks: which nights share one, its number, and where "this week" is. Pure. */
import { mondayOf } from "./dates";

export interface WeekNight {
  date: string;
  blackout: boolean;
  games: { status: string }[];
}

export interface Week<N> {
  monday: string;
  /** Counts weeks with games; null for a week off */
  number: number | null;
  nights: N[];
}

/** Calendar weeks (Monday to Sunday) from nights in date order. */
export function scheduleWeeks<N extends WeekNight>(nights: N[]): Week<N>[] {
  let number = 0;
  return [...Map.groupBy(nights, (n) => mondayOf(n.date))].map(([monday, list]) => ({
    monday,
    number: list.some((n) => !n.blackout && n.games.length) ? ++number : null,
    nights: list,
  }));
}

/** Teams without a game in a week that has some. Playoff weeks have none: being out isn't a bye. */
export function byesOf<T extends { id: string }>(nights: (WeekNight & { playoffs: boolean; playing: string[] })[], teams: T[]): T[] {
  const on = nights.filter((n) => !n.blackout);
  const playing = new Set(on.flatMap((n) => n.playing));
  return !playing.size || on.some((n) => n.playoffs) ? [] : teams.filter((t) => !playing.has(t.id));
}

/** The week with today in it, else the next one with games; -1 once the season is over. */
export function currentWeek(weeks: Week<unknown>[], today: string): number {
  const monday = mondayOf(today);
  return weeks.findIndex((w) => w.monday >= monday && w.number !== null);
}

/** Over with: it has a result, or it was called off and its night has passed. An unscored game stays. */
export const isDone = (status: string, date: string | null, today: string) =>
  status === "final" || status === "forfeit" || ((status === "cancelled" || status === "postponed") && !!date && date < today);
