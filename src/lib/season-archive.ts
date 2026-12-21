export const PAST_PAGE_SIZE = 5;

/** Active seasons (not archived) and one page of past ones (archived), each newest first. `page` starts at 1 and is kept in range. */
export function splitSeasons<T extends { archived_at: string | null; starts_on: string | null }>(seasons: T[], page = 1) {
  // No start date yet sorts first, like the public list
  const newest = (a: T, b: T) =>
    a.starts_on === b.starts_on ? 0 : a.starts_on === null ? -1 : b.starts_on === null ? 1 : b.starts_on.localeCompare(a.starts_on);
  const active = seasons.filter((s) => !s.archived_at).sort(newest);
  const past = seasons.filter((s) => s.archived_at).sort(newest);
  const pages = Math.max(1, Math.ceil(past.length / PAST_PAGE_SIZE));
  const at = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { active, past: past.slice((at - 1) * PAST_PAGE_SIZE, at * PAST_PAGE_SIZE), page: at, pages };
}
