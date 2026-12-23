import { addDays, isDate, weekday } from "./dates";

export interface SeasonNight {
  plays_on: string;
  blackout: boolean;
}

const MAX_NIGHTS = 370;

/**
 * Every regular-season night: from `start`, on the given weekdays (0 = Sunday … 6 = Saturday), until `weeks` weeks
 * have games. A skipped date stays on the list, marked, with no games. A week whose every game day is skipped doesn't
 * count, so the season runs a week longer; a week with one of two days skipped still counts. Weeks run Sunday to
 * Saturday. `moved`: skipped dates whose games went to another date, so their week still counts. Throws a message fit to show an admin.
 */
export function seasonNights(
  start: string,
  weeks: number,
  weekdays: number[],
  skipped: string[] = [],
  moved: string[] = [],
): SeasonNight[] {
  if (!isDate(start)) throw new Error("Enter the start date.");
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) throw new Error("Enter how many weeks, 1 to 52.");
  const days = new Set(weekdays);
  if (!days.size || [...days].some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error("Pick the days it plays.");
  if (skipped.some((b) => !isDate(b))) throw new Error("A skipped date isn't a date.");
  const off = new Set(skipped);
  const nights: SeasonNight[] = [];
  let counted = 0;
  let weekHasGames = false;
  for (let d = start; ; d = addDays(d, 1)) {
    // A new week starts on Sunday: count the one that just ended if it had games
    if (weekday(d) === 0 && d !== start) {
      if (weekHasGames) counted++;
      weekHasGames = false;
      if (counted === weeks) return nights;
    }
    if (!days.has(weekday(d))) continue;
    if (nights.length >= MAX_NIGHTS) throw new Error("That's too many nights.");
    const blackout = off.has(d);
    nights.push({ plays_on: d, blackout });
    if (!blackout || moved.includes(d)) weekHasGames = true;
  }
}

/** The most weeks (0 to 52) whose nights all fall by `endsOn`. */
export function weeksUntil(startsOn: string, endsOn: string, weekdays: number[]): number {
  let weeks = 0;
  while (weeks < 52 && seasonNights(startsOn, weeks + 1, weekdays, []).at(-1)!.plays_on <= endsOn) weeks++;
  return weeks;
}
