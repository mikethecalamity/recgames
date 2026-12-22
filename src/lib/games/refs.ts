/** The Referees pages' rules. Who refs a game is refFor (scorecard.ts). Pure. */
import { refFor, type RefAssignment } from "./scorecard";
import { channelsFor, type SendBy } from "./scorecard-send";

/** How many of these courts have a usual ref (their own, or the one for every game). Swaps don't count. */
export function courtsCovered(courtIds: string[], assignments: RefAssignment[]): number {
  const usual = assignments.filter((a) => !a.dayId && !a.matchId);
  return courtIds.filter((courtId) => refFor({ id: "", dayId: null, courtId }, usual)).length;
}

/** "3 refs · 2 venues covered" */
export function refsSummary(refs: number, courtIds: string[], assignments: RefAssignment[]): string {
  const count = `${refs} ref${refs === 1 ? "" : "s"}`;
  if (!refs || !courtIds.length) return count;
  const n = courtsCovered(courtIds, assignments);
  return `${count} · ${n} venue${n === 1 ? "" : "s"} covered`;
}

export interface RefGame {
  id: string;
  startsAt: string | null;
  teamIds: (string | null)[];
  ref: string | null;
}

/** How long a game is taken to last: the closest two of the season's time slots, at most an hour. */
export function gameMinutes(slots: { weekday: number | null; starts_at: string }[]): number {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const gaps = slots.flatMap((a) =>
    slots.flatMap((b) => (a.weekday === b.weekday && mins(b.starts_at) > mins(a.starts_at) ? [mins(b.starts_at) - mins(a.starts_at)] : [])),
  );
  return Math.min(60, ...gaps);
}

/**
 * Things to warn about (never block): a ref with two games that overlap, or reffing while their own team plays.
 * `teamOf` is the team each ref plays on this season. Keyed by game id.
 */
export function refWarnings(
  games: RefGame[],
  teamOf: Map<string, string>,
  nameOf: (officialId: string) => string,
  minutes = 60,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const g of games) {
    if (!g.ref || !g.startsAt) continue;
    const atOnce = games.filter((o) => o.startsAt && Math.abs(Date.parse(o.startsAt) - Date.parse(g.startsAt!)) < minutes * 60_000);
    const team = teamOf.get(g.ref);
    const list: string[] = [];
    if (atOnce.some((o) => o.id !== g.id && o.ref === g.ref)) list.push(`${nameOf(g.ref)} is at two venues at once.`);
    if (team && atOnce.some((o) => o.teamIds.includes(team))) list.push(`${nameOf(g.ref)} is playing at this time.`);
    if (list.length) out.set(g.id, list);
  }
  return out;
}

/** What copy_refs returns; `everyGame` in the court lists is the usual ref for every game. */
export interface CopyReport {
  refs: number;
  inactive: number;
  copied: string[];
  unused: string[];
  chosen: string[];
}
const everyGame = "00000000-0000-0000-0000-000000000000";

export function copyMessage(r: CopyReport, courtName: (id: string) => string): string {
  const names = (ids: string[]) => ids.map((id) => (id === everyGame ? "every game" : courtName(id))).join(", ");
  return [
    `Copied ${r.refs} ref${r.refs === 1 ? "" : "s"}${r.copied.length ? ` and the usual ref for ${names(r.copied)}` : ""}.`,
    r.inactive ? `Skipped ${r.inactive} inactive ref${r.inactive === 1 ? "" : "s"}.` : "",
    r.unused.length ? `Skipped ${names(r.unused)}: not used this season.` : "",
    r.chosen.length ? `Kept this season's choice for ${names(r.chosen)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * What to tell an admin about a ref's or captain's scorecard, by the send rules (channelsFor). `soft`: it still goes,
 * another way. Null: nothing to say.
 */
export function contactGap(
  name: string,
  contact: { phone: string | null; email: string | null },
  textsReady: boolean,
  rule: string,
  by: SendBy,
): { text: string; soft: boolean } | null {
  const texted = by !== "email" && textsReady && rule !== "email";
  const channels = channelsFor(by, contact, textsReady, rule);
  if (!channels.length) {
    const what = !texted ? "no email" : "no phone number or email";
    return { soft: false, text: `${name} has ${what}, so they can't be sent their scorecard` };
  }
  if (texted && !channels.includes("text")) return { soft: true, text: `${name} has no phone number, so their scorecard goes by email` };
  if (by === "both" && !channels.includes("email"))
    return { soft: true, text: `${name} has no email, so their scorecard goes by text only` };
  return null;
}
