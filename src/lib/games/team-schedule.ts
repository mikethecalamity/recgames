/** What a team's public page and calendar feed show. Pure. */

/** The one place a public name is written out. */
export const publicName = (p: { first_name: string; last_name: string }) => `${p.first_name} ${p.last_name}`.trim();

export const DEFAULT_MINUTES = 60;

/**
 * How long a match lasts: a playoff bracket's minutes per set times its sets, else the gap between the season's time
 * slots, else an hour. `playoffs` is the stored settings document, read defensively.
 */
export function matchMinutes(
  slots: { starts_at: string; weekday?: number | null }[],
  playoffs: unknown,
  bracketKey: string | null,
  sets: number,
): number {
  if (bracketKey && Array.isArray(playoffs)) {
    const per = (playoffs as { key?: string; schedule?: { minutesPerSet?: unknown } }[]).find((b) => b?.key === bracketKey)?.schedule
      ?.minutesPerSet;
    if (typeof per === "number" && per > 0) return per * sets;
  }
  const gaps = [...Map.groupBy(slots, (s) => s.weekday ?? -1).values()].flatMap((list) => {
    const at = list.map((s) => Number(s.starts_at.slice(0, 2)) * 60 + Number(s.starts_at.slice(3, 5))).sort((a, b) => a - b);
    return at.slice(1).map((t, i) => t - at[i]);
  });
  const gap = Math.min(...gaps.filter((g) => g >= 20 && g <= 240));
  return Number.isFinite(gap) ? gap : DEFAULT_MINUTES;
}
