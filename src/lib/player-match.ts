import { findNameMatches, type NameMatch } from "./name-match";
import { slugify } from "./slug";

export interface KnownPlayer {
  id: string;
  slug: string;
  first_name: string;
  last_name: string;
}

export interface Candidate {
  player_id: string;
  name: string;
  reason: NameMatch["reason"];
}

/**
 * Existing players an imported name could be, likeliest first. `sure` is the one to link without asking: the only
 * player with exactly that first and last name. Anything else (a nickname, a typo, no last name, two people with one
 * name) is a question for the admin.
 */
export function linkPlayer(
  row: { firstName: string; lastName: string },
  known: KnownPlayer[],
): { sure: string | null; candidates: Candidate[] } {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  // Compared as written too: name-match keeps only a–z, so names in other alphabets need this
  const exact = known.filter((k) => same(k.first_name, row.firstName) && same(k.last_name, row.lastName));
  const bySlug = new Map(known.map((k) => [k.slug, k]));
  const seen = new Set(exact.map((k) => k.id));
  return {
    sure: exact.length === 1 && row.lastName.trim() ? exact[0].id : null,
    candidates: [
      ...exact.map((k) => ({ player_id: k.id, name: `${k.first_name} ${k.last_name}`.trim(), reason: "same name" as const })),
      ...findNameMatches(row.firstName, row.lastName, known)
        .map((m) => ({ player_id: bySlug.get(m.slug)!.id, name: m.name, reason: m.reason }))
        .filter((m) => !seen.has(m.player_id)),
    ],
  };
}

/**
 * Before a typed-in player is created: null to go ahead, else what to tell the admin. `known` is null when the players
 * couldn't be loaded, which stops the add rather than risking a duplicate. `newPerson` is the name the admin has
 * already said is someone new, so an edited name is asked about again.
 */
export function samePersonCheck(
  typed: { first_name: string; last_name: string },
  known: KnownPlayer[] | null,
  newPerson: string,
): { error: string } | { name: string; candidates: Candidate[] } | null {
  if (!known) return { error: "Couldn't load your players. Try again." };
  const name = `${typed.first_name} ${typed.last_name}`.trim();
  if (newPerson === name) return null;
  const { candidates } = linkPlayer({ firstName: typed.first_name, lastName: typed.last_name }, known);
  return candidates.length ? { name, candidates } : null;
}

/** A player slug for this name that isn't in `taken`: ada-lovelace, ada-lovelace-2, ... */
export function uniquePlayerSlug(first: string, last: string, taken: Set<string>): string {
  const base = slugify(first, last) || "player";
  let s = base;
  for (let n = 2; taken.has(s); n++) s = `${base}-${n}`;
  return s;
}
