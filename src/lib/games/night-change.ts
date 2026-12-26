/**
 * Changing a whole night (docs/spec/schedule.md, "Change a night"): where each night goes, whether the playoffs have to move too, who
 * is affected and what they're told. Pure; the change_night database function applies it.
 */
import { addDays, isDate, weekday } from "./dates";
import { clip, shortNight, textFrom } from "./scorecard-send";

export interface ChangeNight {
  id: string;
  date: string;
  playoffs: boolean;
  /** A skipped date */
  off: boolean;
  /** Games that can still move: no score and not cancelled */
  games: { home: string | null; away: string | null; officialId: string | null }[];
  /** It also has games that stay where they are (scored or cancelled) */
  stays: boolean;
}

export type Change = { kind: "move"; to: string } | { kind: "shift" } | { kind: "end" } | { kind: "cancel" };

export interface Plan {
  moves: { id: string; from: string; to: string }[];
  /** The night to cancel instead */
  cancel: string | null;
  /** The emptied date becomes a skipped week, which the season's weeks don't count */
  skip: boolean;
  playoffDays: number;
  /** Set when the playoffs could move along. `must`: the regular season would run into them */
  playoffs: { from: string; to: string; must: boolean } | null;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const dayName = (date: string) => DAYS[weekday(date)];
/** Something is on it: it can't be landed on */
const busy = (n: ChangeNight) => n.games.length > 0 || n.stays;

/** `movePlayoffs`: the admin's answer; undefined = move them only if they have to. */
export function planChange(
  nights: ChangeNight[],
  id: string,
  change: Change,
  today: string,
  movePlayoffs?: boolean,
): Plan | { error: string } {
  const night = nights.find((n) => n.id === id);
  if (!night?.games.length) return { error: "Pick a night with games left to play." };
  const none = { moves: [], cancel: null, skip: false, playoffDays: 0, playoffs: null };
  if (change.kind === "cancel")
    return night.playoffs ? { error: "A playoff night can't be cancelled. Move it instead." } : { ...none, cancel: id };
  if (change.kind === "end" && night.playoffs) return { error: "Only a regular-season night can move to the end of the regular season." };

  const off = new Set(nights.filter((n) => n.off).map((n) => n.date));
  // Skipped dates, and nights that are done with (cancelled or played), are jumped
  const done = new Set(nights.filter((n) => !n.playoffs && n.stays && !n.games.length).map((n) => n.date));
  const weekLater = (date: string) => {
    let d = addDays(date, 7);
    while (off.has(d) || done.has(d)) d = addDays(d, 7);
    return d;
  };
  // An empty night moves along too; one that's all played or cancelled stays
  const movable = nights.filter((n) => !n.off && (n.games.length > 0 || !n.stays));
  const regular = movable.filter((n) => !n.playoffs);
  const playoffNights = movable.filter((n) => n.playoffs).sort((a, b) => a.date.localeCompare(b.date));
  const to = new Map<ChangeNight, string>();
  let playoffDays = 0;

  if (change.kind === "move") {
    if (!isDate(change.to)) return { error: "Pick the new date." };
    if (change.to === night.date) return { error: "Pick a different date." };
    // Rounds follow each other, so playoff nights stay in order
    const passed =
      night.playoffs && nights.filter((n) => n.playoffs && !n.off).find((n) => n !== night && n.date < night.date !== n.date < change.to);
    if (passed) return { error: `Playoff nights have to stay in order: this one can't pass ${shortNight(passed.date)}.` };
    const lastRegular = nights
      .filter((n) => !n.playoffs && !n.off && (n.games.length || n.stays))
      .map((n) => n.date)
      .sort()
      .at(-1);
    if (night.playoffs && lastRegular && change.to < lastRegular)
      return { error: `Playoffs come after the regular season, which runs to ${shortNight(lastRegular)}.` };
    to.set(night, change.to);
  } else if (change.kind === "end") {
    const last = nights
      .filter((n) => !n.off && !n.playoffs && weekday(n.date) === weekday(night.date))
      .map((n) => n.date)
      .sort()
      .at(-1)!;
    if (last === night.date) return { error: `This is already the last ${dayName(last)} of the regular season.` };
    to.set(night, weekLater(last));
  } else if (night.playoffs) {
    // Rounds follow each other, so every later playoff night moves, whatever its weekday
    const later = playoffNights.filter((n) => n.date >= night.date);
    let days = 7;
    while (later.some((n) => off.has(addDays(n.date, days)))) days += 7;
    for (const n of later) to.set(n, addDays(n.date, days));
  } else {
    for (const n of regular) if (n.date >= night.date && weekday(n.date) === weekday(night.date)) to.set(n, weekLater(n.date));
  }

  let playoffs: Plan["playoffs"] = null;
  if (!night.playoffs && change.kind !== "move" && playoffNights.length) {
    const lastRegular = nights
      .filter((n) => !n.off && !n.playoffs)
      .map((n) => to.get(n) ?? n.date)
      .sort()
      .at(-1)!;
    const first = playoffNights[0].date;
    // Playoffs on the last regular date stay with it
    const shared = nights.some((n) => !n.off && !n.playoffs && n.date === first);
    const clear = (date: string) => (shared ? date >= lastRegular : date > lastRegular);
    let days = 7;
    while (!clear(addDays(first, days)) || playoffNights.some((n) => off.has(addDays(n.date, days)))) days += 7;
    playoffs = { from: first, to: addDays(first, days), must: !clear(first) };
    if (movePlayoffs ?? playoffs.must) {
      playoffDays = days;
      for (const n of playoffNights) to.set(n, addDays(n.date, days));
    }
  }

  const taken = new Map<string, ChangeNight>();
  for (const n of nights) if (!n.off && busy(n) && (!to.has(n) || n.stays)) taken.set(n.date, n);
  for (const [n, date] of to) {
    if (!n.games.length) {
      if (taken.has(date)) to.delete(n); // nothing on it to move
      continue;
    }
    if (date < today) return { error: `${shortNight(date)} has already passed.` };
    const there = taken.get(date);
    if (there?.playoffs) return { error: `The playoffs are on ${shortNight(date)}. Move them too, or pick another date.` };
    if (there) return { error: `There are already games on ${shortNight(date)}. Pick another date.` };
  }
  return {
    ...none,
    moves: [...to].map(([n, date]) => ({ id: n.id, from: n.date, to: date })).sort((a, b) => a.from.localeCompare(b.from)),
    skip: change.kind === "shift",
    playoffDays,
    playoffs,
  };
}

/** The same plan, so what was previewed (and written to the players) is what happens. */
export const planKey = (p: Pick<Plan, "moves" | "cancel">) => [p.cancel, ...p.moves.map((m) => `${m.id}>${m.to}`)].join();

/** The message the admin starts from. */
export function changeMessage(night: ChangeNight, change: Change, plan: Plan): string {
  const was = shortNight(night.date);
  const move = plan.moves.find((m) => m.id === night.id);
  const now = move ? shortNight(move.to) : "";
  const playoffs = plan.playoffDays && plan.playoffs ? ` The playoffs now start ${shortNight(plan.playoffs.to)}.` : "";
  switch (change.kind) {
    case "cancel":
      return `Games on ${was} are cancelled and won't be made up.`;
    case "move":
      return `Games on ${was} are moved to ${now}, same times and places.`;
    case "end":
      return `Games on ${was} are moved to ${now}, at the end of the regular season. Same times and places.${playoffs}`;
    case "shift":
      return night.playoffs
        ? `No playoff games on ${was}. They're now on ${now}, and later playoff nights move back too.`
        : `No games on ${was}. They're now on ${now}, and every ${dayName(night.date)} after that moves back a week too.${playoffs}`;
  }
}

/** Who the change touches: the teams on the nights that change (all of them when a game's teams aren't known) and their refs. */
export function affected(nights: ChangeNight[], plan: Plan): { teams: Set<string> | "all"; officials: Set<string> } {
  const ids = new Set([...plan.moves.map((m) => m.id), plan.cancel]);
  const games = nights.filter((n) => ids.has(n.id)).flatMap((n) => n.games);
  return {
    teams: games.some((g) => !g.home || !g.away) ? "all" : new Set(games.flatMap((g) => [g.home!, g.away!])),
    officials: new Set(games.flatMap((g) => g.officialId ?? [])),
  };
}

export interface People {
  roster: { playerId: string; teamId: string }[];
  officials: { officialId: string; playerId: string }[];
}

/** The players (and refs) to tell, each once. */
export function audience(nights: ChangeNight[], plan: Plan, people: People, refs: boolean): string[] {
  const { teams, officials } = affected(nights, plan);
  return recipients(people, teams, refs ? officials : new Set());
}

/** The players on `teams` and the refs in `officials`, each once. */
export const recipients = (people: People, teams: Set<string> | "all", officials: Set<string> | "all"): string[] => [
  ...new Set([
    ...people.roster.filter((p) => teams === "all" || teams.has(p.teamId)).map((p) => p.playerId),
    ...people.officials.filter((o) => officials === "all" || officials.has(o.officialId)).map((o) => o.playerId),
  ]),
];

export const MESSAGE_MAX = 500;

/** The text as it goes out: plain letters, the league first, how to stop last. */
export const changeText = (league: string, message: string, url: string | null) =>
  `${textFrom(league)} ${clip(message, MESSAGE_MAX)}${url ? ` ${url}` : ""} Reply STOP to opt out.`;

/** The email's subject for an admin's own message, after the league's name. */
export const messageSubject = (team?: string) => (team ? `message for ${team}` : "message for everyone");
