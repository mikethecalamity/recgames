/**
 * The personal link page's logic (docs/scores.md): what state each game is in, what can be done on its card and the
 * order they're listed in. Pure.
 */
import { orderNights, type ResultStatus, type Score } from "./scorecard";
import { setsToWin, type MatchFormat, type SetRules } from "./sets";

export interface LinkCard {
  id: string;
  /** The night, as YYYY-MM-DD where the league plays */
  date: string | null;
  time: string | null;
  court: string | null;
  /** Their name as the link holder may see it */
  ref?: string;
  playoffs: boolean;
  /** "Gold · Semifinal 1" for a playoff game */
  label?: string | null;
  /** A playoff game nobody can score yet: its teams aren't known, or it's a second final that may not be played */
  pending?: "teams" | "if-needed" | null;
  home: string;
  away: string;
  format: MatchFormat;
  rules?: SetRules;
  setWord: string;
  score: Score;
  result: ResultStatus;
  /** Its score can be entered */
  started: boolean;
  /** When it can, if not yet (ms) */
  opensAt?: number | null;
  /** That time where the league plays, "6:55 PM" */
  opens?: string | null;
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

export type CardState = "pending" | "off" | "admins" | "check" | "confirmed" | "waiting" | "entered" | "upcoming" | "open" | "closed";

export function cardState(c: LinkCard): CardState {
  if (c.pending) return "pending";
  if (c.off) return "off";
  if (c.withAdmins) return "admins";
  if (c.toCheck) return "check";
  if (c.result === "confirmed") return "confirmed";
  if (c.result === "entered") return c.mine ? "waiting" : "entered";
  if (!c.started) return "upcoming";
  return c.canSave ? "open" : "closed";
}

export const STATE_LABEL: Record<CardState, string> = {
  pending: "Waiting for teams",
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

const minutes = (time: string | null) => {
  const m = /(\d+):(\d+)\s*([AP])?/i.exec(time ?? "");
  if (!m) return 0;
  const h = m[3] ? (Number(m[1]) % 12) + (m[3].toUpperCase() === "P" ? 12 : 0) : Number(m[1]);
  return h * 60 + Number(m[2]);
};
/** Games at the same time stay as they came: by venue */
const byTime = (a: LinkCard, b: LinkCard) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || minutes(a.time) - minutes(b.time);

export type LinkItem = { heading: string } | { card: LinkCard };

/**
 * Headings and games as one list (so a card keeps what's typed when it moves): what's waiting for them, their next
 * game, then the other nights with the latest one still missing a score on top.
 */
export function arrangeCards(cards: LinkCard[], today: string): LinkItem[] {
  const sorted = [...cards].sort(byTime);
  // One night (what a link covers): just the games in time order
  if (new Set(sorted.map((c) => c.date)).size < 2) return sorted.map((card) => ({ card }));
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

/**
 * How many of the boxes are needed: in a best of 3, two once a team has won both. What was typed past them stays in the rows, in
 * case an earlier score is being corrected, but isn't shown or sent (Mike, Dec 25).
 */
export function openRows(rows: string[][], format: MatchFormat): number {
  if (format.kind !== "best_of") return rows.length;
  const won = [0, 0];
  for (const [i, [home, away]] of rows.entries()) {
    if (!home || !away) break;
    if (Number(home) !== Number(away)) won[Number(home) > Number(away) ? 0 : 1]++;
    if (Math.max(...won) >= setsToWin(format)) return i + 1;
  }
  return rows.length;
}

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

// ---------------------------------------------------------------------------
// The page's words
// ---------------------------------------------------------------------------
export const pageTitle = (night: string, today: string, cards: { time: string | null }[] = []) => {
  // Every game before 5 PM
  const day = cards.length > 0 && cards.every((c) => c.time && minutes(c.time) < 17 * 60);
  return `Scorecards for ${night !== today ? dayLabel(night) : day ? "today" : "tonight"}`;
};

/** A score typed but not saved yet, kept on the phone. `base`: the saved score it was typed over, as JSON. */
export const draftText = (rows: [string, string][], base: string) => JSON.stringify({ rows, base });

/** What was kept, or null when there's nothing, it's what is saved now, or the game has another number of sets. */
export function readDraft(text: string | null, saved: Score, sets: number): { rows: [string, string][]; base: string } | null {
  try {
    const d = JSON.parse(text ?? "null") as { rows: [string, string][]; base: string } | null;
    if (typeof d?.base !== "string" || d.rows.length !== sets) return null;
    if (!d.rows.every((r) => r.length === 2 && r.every((v) => /^\d{0,3}$/.test(v)))) return null;
    return d.rows.join() === scoreRows(saved, sets).join() ? null : d;
  } catch {
    return null;
  }
}

/** What to do with the boxes; null when there's nothing to fill in. `auto`: they save by themselves (a ref's). */
export function entryHint(cards: LinkCard[], auto = false): string | null {
  const open = cards.filter((c) => cardMode(c) === "edit");
  if (!open.length) return null;
  const word = open[0].setWord.toLowerCase();
  if (open.every((c) => c.format.sets === 1))
    return auto ? "Enter the score. It saves by itself." : "Enter the score, then save that match.";
  // Only a best-of can end with sets unplayed
  const blank = open.some((c) => c.format.kind === "best_of" && c.format.sets > 1);
  return `Enter points for each ${word}${auto ? ". It saves by itself once they're all in." : ", then save that match."}${blank ? ` ${word[0].toUpperCase()}${word.slice(1)}s that aren't needed lock by themselves.` : ""}`;
}

/** "Match 1 of 2" counts within a night, in time order. */
export function matchNumbers(cards: LinkCard[]): Map<string, { n: number; of: number }> {
  const out = new Map<string, { n: number; of: number }>();
  for (const date of new Set(cards.map((c) => c.date))) {
    const night = cards.filter((c) => c.date === date).sort(byTime);
    night.forEach((c, i) => out.set(c.id, { n: i + 1, of: night.length }));
  }
  return out;
}

export type Tone = "green" | "amber" | "gray";

export function cardPill(c: LinkCard, dirty: boolean): { label: string; tone: Tone } {
  const state = cardState(c);
  const editing = cardMode(c) === "edit";
  if (editing && (dirty || state === "open")) return { label: "Not saved", tone: "gray" };
  if (editing && (state === "confirmed" || state === "waiting")) return { label: "Saved", tone: "green" };
  const tone = state === "confirmed" ? "green" : state === "admins" || state === "check" || state === "waiting" ? "amber" : "gray";
  return { label: c.pending === "if-needed" ? "If needed" : STATE_LABEL[state], tone };
}

/** What takes the Save button's place. `at` is set when they saved it just now. */
export function savedText(at: string | null, waiting: boolean, playoffs: boolean): string {
  const saved = at ? `Saved at ${at}.` : "Saved.";
  if (waiting) return `${saved} Waiting for the other team to confirm.`;
  return playoffs ? saved : `${saved} Standings updated.`;
}
