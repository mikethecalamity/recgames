/**
 * The personal link page's logic (docs/scores.md): what state each game is in, what can be done on its card and the
 * order they're listed in. Pure.
 */
import { orderNights, type ResultStatus, type Score } from "./scorecard";
import type { MatchFormat, SetRules } from "./sets";

export interface LinkCard {
  id: string;
  /** The night, as YYYY-MM-DD where the league plays */
  date: string | null;
  time: string | null;
  court: string | null;
  /** Their name as the link holder may see it */
  ref?: string;
  playoffs: boolean;
  home: string;
  away: string;
  format: MatchFormat;
  rules?: SetRules;
  setWord: string;
  score: Score;
  result: ResultStatus;
  started: boolean;
  /** Cancelled or postponed */
  off: boolean;
  canSave: boolean;
  /** They're asked to confirm it or say it's not right */
  toCheck: boolean;
  canDispute: boolean;
  /** Their team entered the score that's waiting */
  mine: boolean;
  /** An admin has a "That's not right" on it (theirs, or one that freezes it) */
  withAdmins: boolean;
}

export type CardState = "off" | "admins" | "check" | "confirmed" | "waiting" | "entered" | "upcoming" | "open" | "closed";

export function cardState(c: LinkCard): CardState {
  if (c.off) return "off";
  if (c.withAdmins) return "admins";
  if (c.toCheck) return "check";
  if (c.result === "confirmed") return "confirmed";
  if (c.result === "entered") return c.mine ? "waiting" : "entered";
  if (!c.started) return "upcoming";
  return c.canSave ? "open" : "closed";
}

export const STATE_LABEL: Record<CardState, string> = {
  off: "Off",
  admins: "With the admins",
  check: "Check this score",
  confirmed: "✓ Confirmed",
  waiting: "Waiting for the other team",
  entered: "Entered, not confirmed",
  upcoming: "Not played yet",
  open: "No score yet",
  closed: "No score yet",
};

/** What the card shows first: the score to check, boxes to fill in, or just the score. */
export const cardMode = (c: LinkCard): "check" | "edit" | "view" => (c.toCheck ? "check" : c.canSave ? "edit" : "view");

export type LinkItem = { heading: string } | { card: LinkCard };

/**
 * Headings and games as one list (so a card keeps what's typed when it moves): what's waiting for them, their next
 * game, then the other nights with the latest one still missing a score on top.
 */
export function arrangeCards(cards: LinkCard[], today: string): LinkItem[] {
  const byTime = (a: LinkCard, b: LinkCard) =>
    (a.date ?? "9999").localeCompare(b.date ?? "9999") || (a.time ?? "").localeCompare(b.time ?? "") || a.id.localeCompare(b.id);
  const sorted = [...cards].sort(byTime);
  const check = sorted.filter((c) => cardState(c) === "check");
  const next = sorted.find((c) => !c.started && !c.off && !check.includes(c));
  const rest = sorted.filter((c) => c !== next && !check.includes(c));
  const nights = orderNights(
    [...new Set(rest.map((c) => c.date))].map((date) => {
      const list = rest.filter((c) => c.date === date);
      return { date, list, unscored: list.filter((c) => c.started && !c.off && c.result === "none").length };
    }),
    today,
  );
  const group = (heading: string, list: LinkCard[]): LinkItem[] => (list.length ? [{ heading }, ...list.map((card) => ({ card }))] : []);
  return [
    ...group("Check this score", check),
    ...group("Next game", next ? [next] : []),
    ...nights.flatMap((n) => group(dayLabel(n.date), n.list)),
  ];
}

export const dayLabel = (d: string | null) =>
  d
    ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
    : "No date yet";

/** A text box pair per set, filled from a saved score. */
export const scoreRows = (s: Score, sets: number): [string, string][] =>
  Array.from({ length: sets }, (_, i) => [s.sets[i]?.home.toString() ?? "", s.sets[i]?.away.toString() ?? ""]);

/** The boxes as a score for checkScore: trailing empty sets are left off; a half-filled set is refused there. */
export function rowsScore(rows: [string, string][]) {
  const filled = rows.reduce((n, r, i) => (r[0] || r[1] ? i + 1 : n), 0);
  const num = (v: string) => (v === "" ? null : Number(v));
  return { status: "final" as const, sets: rows.slice(0, filled).map(([h, a]) => ({ home: num(h), away: num(a) })) };
}

/** "25-20, 18-25" or who forfeited. */
export const scoreText = (s: Score, home: string, away: string) =>
  s.status === "forfeit"
    ? `${s.forfeit === "home" ? away : home} forfeited`
    : s.status === "final"
      ? s.sets.map((x) => `${x.home}-${x.away}`).join(", ") || "no score"
      : s.status;
