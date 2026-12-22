/**
 * Where a game is, as every page and file says it: "RP Court 1" (the venue's nickname, else its name, then the place to
 * play), or just the venue when it has none. A place already named with its venue isn't named twice.
 */
export function venueLabel(venue: { name: string; nickname?: string | null } | null | undefined, place?: string | null): string {
  const short = venue?.nickname || venue?.name || "";
  if (!place) return short;
  const named = [short, venue?.name ?? ""].some((v) => v && ` ${place} `.toLowerCase().includes(` ${v} `.toLowerCase()));
  return named || !short ? place : `${short} ${place}`;
}
