/**
 * Who is sent a scorecard, for which games, and when (docs/scores.md). Pure; src/lib/scorecards.ts sends them.
 *
 * Captains and players get one a night with all their team's games. A ref gets one for the night, or one per game.
 * Each goes out `lead` minutes before its first game, and never more than two hours late.
 */
import { addDays } from "./dates";
import { zonedInstant } from "./links";
import { effectiveEntry, refFor, type RefAssignment, type ScoreRole } from "./scorecard";

export const LEADS = [0, 5, 10, 15, 30, 60, 120] as const;
/** Hours after their last game of the night that someone is reminded of missing scores */
export const REMINDS = [6, 12, 18, 24, 36, 48] as const;
export type RefCards = "night" | "game";
/** Who gets one on a playoff night: the refs on its games, or every ref of the season */
export type PlayoffRefs = "assigned" | "all";
export type SendBy = "text" | "email" | "both";

export interface ScorecardSettings {
  entry: ScoreRole[];
  lead: number;
  /** Hours, one of REMINDS */
  remind: number;
  refs: RefCards;
  playoffs: PlayoffRefs;
  days: number;
  channel: SendBy;
}

export const DEFAULT_SCORECARDS = {
  lead: 15,
  remind: 18,
  refs: "night" as RefCards,
  playoffs: "assigned" as PlayoffRefs,
  days: 7,
  channel: "text" as SendBy,
};

export const isLead = (v: unknown): v is number => (LEADS as readonly unknown[]).includes(v);
export const isRemind = (v: unknown): v is number => (REMINDS as readonly unknown[]).includes(v);
export const isRefCards = (v: unknown): v is RefCards => v === "night" || v === "game";
export const isPlayoffRefs = (v: unknown): v is PlayoffRefs => v === "assigned" || v === "all";
export const isSendBy = (v: unknown): v is SendBy => v === "text" || v === "email" || v === "both";
export const isLinkDays = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 30;

/** Who enters scores where there are no refs: the others, or captains if refs were all there was. */
const withoutRefs = (entry: ScoreRole[], refs: boolean): ScoreRole[] => {
  if (refs) return entry;
  const others = entry.filter((r) => r !== "refs");
  return others.length ? others : ["captains"];
};

/** The season's choices, else the league's, else the defaults (also when the columns haven't landed). */
export function effectiveScorecards(league: object, event?: object | null): ScorecardSettings {
  const l = league as Record<string, unknown>;
  const e = (event ?? {}) as Record<string, unknown>;
  const pick = <T>(key: string, ok: (v: unknown) => v is T, fallback: T) => (ok(e[key]) ? e[key] : ok(l[key]) ? l[key] : fallback) as T;
  return {
    entry: withoutRefs(effectiveEntry(l.score_entry, e.score_entry), l.has_refs !== false),
    lead: pick("scorecard_lead", isLead, DEFAULT_SCORECARDS.lead),
    remind: pick("scorecard_remind", isRemind, DEFAULT_SCORECARDS.remind),
    refs: pick("scorecard_refs", isRefCards, DEFAULT_SCORECARDS.refs),
    playoffs: pick("scorecard_playoffs", isPlayoffRefs, DEFAULT_SCORECARDS.playoffs),
    days: pick("scorecard_days", isLinkDays, DEFAULT_SCORECARDS.days),
    channel: pick("scorecard_channel", isSendBy, DEFAULT_SCORECARDS.channel),
  };
}

/** A game's night where the league plays (YYYY-MM-DD): its scheduled night, else the day it starts. */
export const nightOf = (playsOn: string | null | undefined, startsAt: string | null, timeZone: string): string | null =>
  playsOn ?? (startsAt ? new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(startsAt)) : null);

export interface SendGame {
  id: string;
  night: string | null;
  startsAt: string | null;
  dayId: string | null;
  courtId: string | null;
  home: string | null;
  away: string | null;
  /** Cancelled or postponed */
  off: boolean;
  /** Finished or forfeited */
  done?: boolean;
  /** Its score is locked: not `done` when an admin saved it with sets missing, which only an admin can finish */
  confirmed?: boolean;
  playoffs?: boolean;
}

export interface SendPeople {
  roster: { playerId: string; teamId: string; isCaptain: boolean }[];
  /** Active refs of the organization */
  officials: { officialId: string; playerId: string }[];
  assignments: RefAssignment[];
}

export interface Scorecard {
  playerId: string;
  /** Set on a ref's */
  officialId: string | null;
  kind: "team" | "ref";
  role: "ref" | "captain" | "player";
  night: string;
  /** Has playoff games sent to every ref, whoever is on each. One link a night, so a ref's regular games that night are in it too */
  playoffs?: boolean;
  /** Not the scorecard but the reminder after it: `gameIds` are the games still missing a score */
  reminder?: boolean;
  /** Set on a per-game ref scorecard */
  matchId: string | null;
  /** What a per-game one is for, so a game deleted and made again isn't sent twice: the two teams and which of their
   * games that night. "" for a night's. */
  game: string;
  /** Its games, in time order */
  gameIds: string[];
  /** When it goes out (ms) */
  sendAt: number;
  /** A ref's: when it would go out for each of its later games, so one put on a night under way still gets it before the next */
  laterAt?: number[];
}

/** Every scorecard these games call for. A game with no time, a missing team, called off or finished is left out. */
export function scorecards(settings: ScorecardSettings, games: SendGame[], people: SendPeople): Scorecard[] {
  const playable = games
    .filter((g): g is SendGame & { night: string; startsAt: string } => !!(g.night && g.startsAt && g.home && g.away && !g.off))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id));
  const cards = new Map<string, Scorecard>();
  const add = (card: Omit<Scorecard, "gameIds" | "sendAt" | "laterAt">, g: (typeof playable)[number]) => {
    const key = [card.kind, card.playerId, card.night, card.matchId].join("|");
    const have = cards.get(key);
    // Games are in time order, so the first one sets when it goes out
    const at = Date.parse(g.startsAt) - settings.lead * 60_000;
    if (have) {
      have.gameIds.push(g.id);
      if (card.kind === "ref") (have.laterAt ??= []).push(at);
      have.playoffs ||= card.playoffs;
    } else cards.set(key, { ...card, gameIds: [g.id], sendAt: at });
  };
  const gets = (isCaptain: boolean) => settings.entry.includes("players") || (isCaptain && settings.entry.includes("captains"));
  // How many times each pair has met that night, finished games included, so a number doesn't move as they're played
  const met = new Map<string, number>();
  for (const g of playable) {
    const pair = `${[g.home, g.away].sort().join(":")}`;
    const nth = (met.get(`${g.night}|${pair}`) ?? 0) + 1;
    met.set(`${g.night}|${pair}`, nth);
    if (g.done) continue;
    for (const p of people.roster) {
      if ((p.teamId !== g.home && p.teamId !== g.away) || !gets(p.isCaptain)) continue;
      const role = p.isCaptain ? "captain" : "player";
      add({ playerId: p.playerId, officialId: null, kind: "team", role, night: g.night, matchId: null, game: "" }, g);
    }
    if (!settings.entry.includes("refs")) continue;
    if (g.playoffs && settings.playoffs === "all") {
      // One for the night, even when refs get one per game
      for (const o of people.officials) add({ ...o, kind: "ref", role: "ref", night: g.night, matchId: null, game: "", playoffs: true }, g);
      continue;
    }
    const officialId = refFor(g, people.assignments);
    const ref = people.officials.find((o) => o.officialId === officialId);
    if (ref) {
      const matchId = settings.refs === "game" ? g.id : null;
      const game = matchId ? `${pair}#${nth}` : "";
      add({ playerId: ref.playerId, officialId, kind: "ref", role: "ref", night: g.night, matchId, game }, g);
    }
  }
  return [...cards.values()];
}

/** Nobody is reminded between 9 PM and 8 AM where the league plays: it waits for the morning. */
function daytime(at: number, timeZone: string): number {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(at));
  const morning = zonedInstant(date, "08:00", timeZone).getTime();
  if (at < morning) return morning;
  return at < zonedInstant(date, "21:00", timeZone).getTime() ? at : zonedInstant(addDays(date, 1), "08:00", timeZone).getTime();
}

/**
 * One reminder a night for each person who'd be sent a scorecard and still has games with no score, `remind` hours after
 * the last of their games starts. A ref's is for the whole night, even when they get a scorecard for each game.
 */
export function reminders(settings: ScorecardSettings, games: SendGame[], people: SendPeople, timeZone: string): Scorecard[] {
  const byId = new Map(games.map((g) => [g.id, g]));
  // Scored games still say when their night ended
  const nights = scorecards(
    { ...settings, refs: "night" },
    games.map((g) => ({ ...g, done: false })),
    people,
  );
  return nights.flatMap((card) => {
    const gameIds = card.gameIds.filter((id) => !byId.get(id)!.done && !byId.get(id)!.confirmed);
    if (!gameIds.length) return [];
    const last = Date.parse(byId.get(card.gameIds.at(-1)!)!.startsAt!);
    return [{ ...card, laterAt: undefined, gameIds, reminder: true, sendAt: daytime(last + settings.remind * 60 * 60_000, timeZone) }];
  });
}

/** Still worth sending this long after it was due. */
export const LATE_MS = 2 * 60 * 60_000;

export const dueNow = (cards: Scorecard[], now: number) =>
  cards.filter((c) => [c.sendAt, ...(c.laterAt ?? [])].some((at) => at <= now && now - at <= LATE_MS));

/** The next ones to go out: everything due at the earliest time still ahead. */
export function nextOut(cards: Scorecard[], now: number): Scorecard[] {
  const at = Math.min(...cards.filter((c) => c.sendAt > now).map((c) => c.sendAt));
  return cards.filter((c) => c.sendAt === at);
}

export type Channel = "text" | "email";

/**
 * The ways one person's card goes. Text: a text, or an email for someone with no phone. Email: never a text. Both: each
 * they have. Texting not set up, or an organization that collects only email, means no text. None: they can't be reached.
 */
export function channelsFor(
  by: SendBy,
  contact: { phone: string | null; email: string | null } | undefined,
  textsReady: boolean,
  rule: string,
): Channel[] {
  const text = by !== "email" && textsReady && rule !== "email" && !!contact?.phone;
  const email = !!contact?.email && (by !== "text" || !text);
  return [...(text ? ["text" as const] : []), ...(email ? ["email" as const] : [])];
}

/** "Tue Jan 5" */
export const shortNight = (night: string) =>
  new Date(`${night}T12:00:00Z`)
    .toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
    .replace(",", "");

/** "6:15 PM", with a plain space (the narrow one Intl uses would triple the cost of a text). */
export const clockTime = (at: number | string, timeZone: string) =>
  new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone }).replace(/\s/g, " ");

/** "Tue Jan 5, 6:15 PM, by text: 8 captains, 2 with no phone or email". `textsReady`: this organization can text. */
export function nextOutLine(cards: Scorecard[], unreachable: number, timeZone: string, by: SendBy, textsReady: boolean): string {
  if (!cards.length) return "Nothing coming up.";
  const at = cards[0].sendAt;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(at));
  return `${shortNight(day)}, ${clockTime(at, timeZone)}, ${whoLine(cards, unreachable, by, textsReady)}`;
}

/** "by text: 8 captains, 2 with no phone or email" */
export function whoLine(cards: Scorecard[], unreachable: number, by: SendBy, textsReady: boolean): string {
  const count = (role: Scorecard["role"]) => {
    const n = new Set(cards.filter((c) => c.role === role).map((c) => c.playerId)).size;
    return n ? `${n} ${role}${n === 1 ? "" : "s"}` : null;
  };
  const who = [count("captain"), count("player"), count("ref")].filter(Boolean).join(", ");
  const texts = textsReady && by !== "email";
  const how = !texts ? "email" : by === "both" ? "text and email" : "text";
  const missing = unreachable ? `, ${unreachable} with no ${texts ? "phone or email" : "email"}` : "";
  return `by ${how}: ${who}${missing}`;
}

/** Plain letters only: one emoji or ł would more than double what a text costs. */
export const clip = (s: string, n: number) => {
  const t = s
    .replace(/[\u2018\u2019]/g, "'")
    .normalize("NFKD")
    .replace(/\s+/g, " ")
    .replace(/[^ -~]/g, "")
    .trim();
  return t.length > n ? `${t.slice(0, n - 3)}...` : t;
};

/** How every text starts, like RecDraft's: "Sandbar via RecGames:" */
export const textFrom = (league: string) => `${clip(league, 40)} via RecGames:`;

/** What a scorecard says. It starts with their first name (two people can share a phone). One or two SMS segments, a ref's up to three. */
export function scorecardText(p: {
  /** The admin's "Send me a test" */
  test?: boolean;
  name: string;
  league: string;
  night: string;
  first: string;
  games: number;
  ref: boolean;
  /** Every ref gets the night's playoff games, so it doesn't say "you're reffing" */
  playoffs?: boolean;
  /** A per-game ref scorecard names the game */
  match?: { home: string; away: string };
  url: string;
  /** A ref's: every game of the season, to see and to score */
  schedule?: string;
}): string {
  const team = (s: string) => clip(s, 20) || "a team";
  const what = p.match
    ? `you're reffing ${team(p.match.home)} vs ${team(p.match.away)}, ${shortNight(p.night)} ${p.first}.`
    : `${p.playoffs ? "the games" : p.ref ? "you're reffing" : "your games"} ${shortNight(p.night)}, ${p.games === 1 ? "at" : `${p.games} games from`} ${p.first}.`;
  const name = clip(p.name, 15);
  const line = name ? `${name}, ${what}` : what[0].toUpperCase() + what.slice(1);
  return `${textFrom(p.league)} ${p.test ? "TEST. " : ""}${line} Scores: ${p.url} ${p.schedule ? `Score any game: ${p.schedule} ` : ""}Reply STOP to opt out.`;
}

/** What the reminder says, in one or two SMS segments. */
export function reminderText(p: { name: string; league: string; night: string; games: number; url: string }): string {
  const name = clip(p.name, 15);
  const what =
    p.games === 1
      ? `a score is missing for a game on ${shortNight(p.night)}. Please enter it:`
      : `scores are missing for ${p.games} games on ${shortNight(p.night)}. Please enter them:`;
  return `${textFrom(p.league)} ${name ? `${name}, ${what}` : what[0].toUpperCase() + what.slice(1)} ${p.url} Reply STOP to opt out.`;
}

/** The nights to offer an admin's link for: coming ones first, then past ones, latest first. */
export function linkNights(nights: (string | null)[], today: string): string[] {
  const all = [...new Set(nights.filter((n): n is string => !!n))].sort();
  return [...all.filter((n) => n >= today), ...all.filter((n) => n < today).reverse()];
}
