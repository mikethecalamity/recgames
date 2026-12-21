import { findNameMatches, normalizeName, type NamedPlayer } from "./name-match";

/** "brianna_rivers (2).JPG" → "brianna rivers" */
export function nameFromFile(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2") // BriannaRivers
    .replace(/[_\-.,()[\]0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Best guess at whose photo this is from its file name: "First Last",
 * "Last First" or "Last, First", then nicknames/typos. Only a single clear match counts.
 */
export function guessPlayer<P extends NamedPlayer>(fileName: string, players: P[]): P | undefined {
  const words = nameFromFile(fileName).split(" ").filter(Boolean);
  if (!words.length) return undefined;
  const key = normalizeName(words.join(" "));
  const full = (p: P) => normalizeName(`${p.first_name} ${p.last_name}`);
  const reversed = (p: P) => normalizeName(`${p.last_name} ${p.first_name}`);

  const exact = players.filter((p) => full(p) === key || reversed(p) === key);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return undefined;

  if (words.length < 2) {
    // Just a first name: only if exactly one player has it
    const byFirst = players.filter((p) => normalizeName(p.first_name) === key);
    return byFirst.length === 1 ? byFirst[0] : undefined;
  }
  const tries = [
    findNameMatches(words[0], words.slice(1).join(" "), players),
    findNameMatches(words.at(-1)!, words.slice(0, -1).join(" "), players),
  ];
  for (const matches of tries) {
    if (matches.length === 1) return players.find((p) => p.slug === matches[0].slug);
  }
  return undefined;
}
