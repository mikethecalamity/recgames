/** Active seasons (not archived) and past ones (archived), each newest first. */
export function splitSeasons<T extends { archived_at: string | null; starts_on: string | null }>(seasons: T[]) {
  // No start date yet sorts first, like the public list
  const newest = (a: T, b: T) =>
    a.starts_on === b.starts_on ? 0 : a.starts_on === null ? -1 : b.starts_on === null ? 1 : b.starts_on.localeCompare(a.starts_on);
  const active = seasons.filter((s) => !s.archived_at).sort(newest);
  const past = seasons.filter((s) => s.archived_at).sort(newest);
  return { active, past };
}
