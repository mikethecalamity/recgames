import { slugify } from "./slug";

export interface KnownPlayer {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
}

/** An existing player for an imported row: same email first, else the one player with exactly that name (any case). */
export function matchPlayer(row: { firstName: string; lastName: string; email: string | null }, known: KnownPlayer[]): KnownPlayer | null {
  if (row.email) {
    const e = row.email.toLowerCase();
    const byEmail = known.find((k) => k.email?.toLowerCase() === e);
    if (byEmail) return byEmail;
  }
  const f = row.firstName.trim().toLowerCase();
  const l = row.lastName.trim().toLowerCase();
  const byName = known.filter((k) => k.first_name.trim().toLowerCase() === f && k.last_name.trim().toLowerCase() === l);
  return byName.length === 1 ? byName[0] : null;
}

/** A player slug for this name that isn't in `taken`: ada-lovelace, ada-lovelace-2, ... */
export function uniquePlayerSlug(first: string, last: string, taken: Set<string>): string {
  const base = slugify(first, last) || "player";
  let s = base;
  for (let n = 2; taken.has(s); n++) s = `${base}-${n}`;
  return s;
}
