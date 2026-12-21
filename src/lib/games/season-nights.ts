import { addDays, isDate } from "./dates";

export interface SeasonNight {
  plays_on: string;
  blackout: boolean;
}

const MAX_NIGHTS = 370;

/**
 * Every regular-season night from `start` to `end` (both included), `everyDays` apart (7 = weekly). A blackout date
 * stays on the list, marked, with no games (the season doesn't stretch to make it up). Blackouts that fall between
 * nights are ignored. Throws a message fit to show an admin.
 */
export function seasonNights(start: string, end: string, everyDays: number, blackouts: string[] = []): SeasonNight[] {
  if (!isDate(start) || !isDate(end)) throw new Error("Enter the start and end dates.");
  if (end < start) throw new Error("The season can't end before it starts.");
  if (!Number.isInteger(everyDays) || everyDays < 1 || everyDays > 60) throw new Error("Pick how often it plays.");
  if (blackouts.some((b) => !isDate(b))) throw new Error("A day off isn't a date.");
  const off = new Set(blackouts);
  const nights: SeasonNight[] = [];
  for (let d = start; d <= end; d = addDays(d, everyDays)) {
    if (nights.length >= MAX_NIGHTS) throw new Error("That's too many nights.");
    nights.push({ plays_on: d, blackout: off.has(d) });
  }
  return nights;
}
