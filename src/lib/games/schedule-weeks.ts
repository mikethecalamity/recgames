/** The public schedule's weeks: which nights share one, its number, and where "this week" is. Pure. */
import { mondayOf } from "./dates";

export interface WeekNight {
  date: string;
  blackout: boolean;
  playoffs?: boolean;
  games: { status: string }[];
}

export interface Week<N> {
  monday: string;
  /** Counts weeks with games; null for a week off, or while only the playoffs are on the schedule */
  number: number | null;
  nights: N[];
}

/** Calendar weeks (Monday to Sunday) from nights in date order. */
export function scheduleWeeks<N extends WeekNight>(nights: N[]): Week<N>[] {
  let number = 0;
  const made = nights.some((n) => !n.playoffs && n.games.length);
  return [...Map.groupBy(nights, (n) => mondayOf(n.date))].map(([monday, list]) => ({
    monday,
    number: made && list.some((n) => !n.blackout && n.games.length) ? ++number : null,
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
export function currentWeek(weeks: Week<WeekNight>[], today: string): number {
  const monday = mondayOf(today);
  return weeks.findIndex((w) => w.monday >= monday && w.nights.some((n) => !n.blackout && n.games.length));
}

/** Over with: it has a result, its night has passed, or it's past when it should have ended (`ends`, ms). */
export const isPast = (g: { status: string; ends?: number | null }, date: string | null, today: string, now: number) =>
  g.status === "final" || g.status === "forfeit" || (!!date && date < today) || (!!g.ends && g.ends <= now);

/** How many cards share game i's row with n games, at most three across: 4 is 2 + 2, 5 is 3 + 2, 7 is 3 + 2 + 2. One game keeps its size. */
export function cardsInRow(n: number, i: number): 2 | 3 {
  const rowsOfThree = n - 2 * Math.ceil(n / 3);
  return n === 1 || i < rowsOfThree * 3 ? 3 : 2;
}
