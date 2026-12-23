import type { SetScore } from "./sets";

/** Most quarters, halves, periods or innings one game can have (the database has the same). */
export const MAX_PERIODS = 30;

/** Saved scores by period, or null when there are none or they no longer add up to the final score (it was changed). */
export function periodScores(raw: unknown, final: SetScore | undefined): SetScore[] | null {
  if (!final || !Array.isArray(raw) || !raw.length) return null;
  const list = (raw as [number, number][]).map(([home, away]) => ({ home, away }));
  const sum = (side: "home" | "away") => list.reduce((n, p) => n + p[side], 0);
  return sum("home") === final.home && sum("away") === final.away ? list : null;
}

/** Column headings: 1, 2, 3… and OT for what's played after the usual halves, quarters or periods (innings just go on). */
export function periodLabels(period: { word: string; count: number }, played: number): string[] {
  return Array.from({ length: played }, (_, i) => {
    const extra = i + 1 - period.count;
    if (extra <= 0 || period.word === "Inning") return String(i + 1);
    return extra === 1 ? "OT" : `${extra}OT`;
  });
}
