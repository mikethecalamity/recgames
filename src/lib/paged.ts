/** Every row of a query, 1,000 at a time (one request returns no more). The query must order by something unique. */
export async function everyRow<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(`Couldn't load: ${error.message}`);
    const rows = data as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

/** A long list of ids doesn't fit in one request's address: `.in()` these a piece at a time. */
export const chunks = <T>(list: T[], size = 200): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
