import { parseCsv, toCsv } from "./csv";
import { slugify, uniqueSlug } from "./slug";
import { findPlayerMatches, type NameMatch, type NamedPlayer } from "./name-match";
import type { CustomField } from "./types";

export type FieldValues = Record<string, string | number>;

export interface ImportedPlayer {
  slug: string;
  isNew: boolean;
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  /** Only the fields with a value in the file (blank cells leave existing values alone). */
  field_values: FieldValues;
  line: number;
  /** For new rows: existing players with a similar name (ask before creating). */
  possibleMatches: NameMatch[];
}

export interface ImportResult {
  players: ImportedPlayer[];
  errors: string[];
  warnings: string[];
}

const BUILT_IN: Record<string, keyof ImportedPlayer> = {
  slug: "slug",
  id: "slug",
  "first name": "first_name",
  first: "first_name",
  firstname: "first_name",
  "last name": "last_name",
  last: "last_name",
  lastname: "last_name",
  surname: "last_name",
  email: "email",
  "email address": "email",
  phone: "phone",
  "phone number": "phone",
  mobile: "phone",
  cell: "phone",
};

const norm = (s: string) => s.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");

/**
 * Reads a players CSV. Rows match existing players by slug; rows without a slug
 * are new players and get a slug made from their name. Blank cells never
 * overwrite existing data, so a file with only some columns is a partial update.
 *
 * `sameAs` maps a line number to the admin's answer for a row whose name looks
 * like an existing player: "<slug>" (same person, keep their name),
 * "rename:<slug>" (same person, use the file's name) or "" (new player).
 */
export function readPlayersCsv(
  text: string,
  fields: CustomField[],
  existingPlayers: NamedPlayer[],
  sameAs: Record<number, string> = {},
): ImportResult {
  const existingSlugs = existingPlayers.map((p) => p.slug);
  const rows = parseCsv(text);
  const errors: string[] = [];
  const warnings: string[] = [];
  if (rows.length < 2) return { players: [], errors: ["The file has no player rows under the header."], warnings };

  const fieldsByName = new Map(fields.map((f) => [norm(f.name), f]));
  const header = rows[0];
  const columns = header.map((h) => {
    const key = norm(h);
    if (BUILT_IN[key]) return { kind: "builtin" as const, key: BUILT_IN[key] };
    const field = fieldsByName.get(key);
    if (field) return { kind: "field" as const, field };
    if (key) warnings.push(`Column "${h.trim()}" doesn't match a player field, so it was skipped.`);
    return { kind: "skip" as const };
  });

  const hasName = columns.some((c) => c.kind === "builtin" && c.key === "first_name");
  const hasSlug = columns.some((c) => c.kind === "builtin" && c.key === "slug");
  if (!hasName && !hasSlug) errors.push('The header needs a "first name" column (or a "slug" column to update existing players).');

  const existing = new Set(existingSlugs.map((s) => s.toLowerCase()));
  const taken = new Set(existing);
  const seen = new Set<string>();
  const players: ImportedPlayer[] = [];

  rows.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const player: ImportedPlayer = { slug: "", isNew: false, field_values: {}, line, possibleMatches: [] };

    columns.forEach((col, c) => {
      const value = (cells[c] ?? "").trim();
      if (!value || col.kind === "skip") return;
      if (col.kind === "builtin") {
        (player[col.key] as string) = value;
        return;
      }
      const { field } = col;
      if (field.type === "number") {
        const n = Number(value);
        if (Number.isFinite(n)) player.field_values[field.id] = n;
        else errors.push(`Line ${line}: ${field.name} should be a number, got "${value}".`);
      } else if (field.type === "choice") {
        const match = field.options.find((o) => o.toLowerCase() === value.toLowerCase());
        if (match) player.field_values[field.id] = match;
        else errors.push(`Line ${line}: ${field.name} must be one of ${field.options.join(", ")}; got "${value}".`);
      } else {
        player.field_values[field.id] = value;
      }
    });

    if (player.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(player.email)) {
      errors.push(`Line ${line}: "${player.email}" doesn't look like an email address.`);
    }

    if (player.slug) {
      player.slug = slugify(player.slug);
      player.isNew = !existing.has(player.slug);
      if (player.isNew && !player.first_name) {
        errors.push(`Line ${line}: no player has the slug "${player.slug}", and there's no first name to add them as new.`);
      }
    } else if (player.first_name && sameAs[line] && existing.has(sameAs[line].replace(/^rename:/, ""))) {
      // Admin confirmed this row is an existing player with a different spelling.
      // Keep their current name unless they chose to rename them.
      const rename = sameAs[line].startsWith("rename:");
      player.slug = sameAs[line].replace(/^rename:/, "");
      player.isNew = false;
      if (!rename) {
        delete player.first_name;
        delete player.last_name;
      }
    } else if (player.first_name) {
      player.slug = uniqueSlug(slugify(player.first_name, player.last_name ?? ""), taken);
      player.isNew = true;
      if (!(line in sameAs))
        player.possibleMatches = findPlayerMatches(player.first_name, player.last_name ?? "", player.email, player.phone, existingPlayers);
    } else {
      errors.push(`Line ${line}: needs a first name or a slug.`);
      return;
    }

    if (seen.has(player.slug)) {
      errors.push(
        sameAs[line]
          ? `Line ${line}: another row is already updating ${player.slug}.`
          : `Line ${line}: "${player.slug}" appears more than once in the file.`,
      );
      return;
    }
    seen.add(player.slug);
    taken.add(player.slug);
    players.push(player);
  });

  return { players, errors, warnings };
}

/** Example CSV for the organization's fields, with two sample players. */
export function exampleCsv(fields: CustomField[]): string {
  const header = ["slug", "first name", "last name", "email", "phone", ...fields.map((f) => f.name)];
  const sample = (i: number) => (f: CustomField) =>
    f.type === "number" ? String(70 + i) : f.type === "choice" ? (f.options[i % f.options.length] ?? "") : i ? "Lefty" : "Righty";
  return toCsv([
    header,
    ["", "Alex", "Rivera", "alex@example.com", "555-010-0001", ...fields.map(sample(0))],
    ["", "Sam", "Chen", "sam@example.com", "555-010-0002", ...fields.map(sample(1))],
  ]);
}

export interface ExportPlayer {
  slug: string;
  first_name: string;
  last_name: string;
  field_values: FieldValues;
  email?: string | null;
  phone?: string | null;
}

/** Current players as CSV; edit it and import it back to bulk update. */
export function playersCsv(players: ExportPlayer[], fields: CustomField[]): string {
  return toCsv([
    ["slug", "first name", "last name", "email", "phone", ...fields.map((f) => f.name)],
    ...players.map((p) => [
      p.slug,
      p.first_name,
      p.last_name,
      p.email ?? "",
      p.phone ?? "",
      ...fields.map((f) => p.field_values[f.id] ?? ""),
    ]),
  ]);
}

export interface CurrentPlayer {
  slug: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  field_values: FieldValues;
}

export interface FieldChange {
  /** "first_name" | "last_name" | "email" | "phone" | "field:<custom field id>" */
  key: string;
  label: string;
  before: string;
  after: string;
}

export interface PlayerChanges {
  slug: string;
  name: string;
  changes: FieldChange[];
}

const show = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/**
 * For rows that update existing players: only the values that would actually
 * change, as before → after. Rows with nothing different are left out.
 */
export function importChanges(players: ImportedPlayer[], current: CurrentPlayer[], fields: CustomField[]): PlayerChanges[] {
  const bySlug = new Map(current.map((p) => [p.slug, p]));
  const result: PlayerChanges[] = [];

  for (const p of players) {
    if (p.isNew) continue;
    const before = bySlug.get(p.slug);
    if (!before) continue;
    const changes: FieldChange[] = [];
    const check = (key: string, label: string, was: unknown, now: unknown, same = (a: string, b: string) => a === b) => {
      if (now === undefined) return; // blank cell: unchanged
      if (!same(show(was).trim(), show(now).trim())) changes.push({ key, label, before: show(was), after: show(now) });
    };

    check("first_name", "First name", before.first_name, p.first_name);
    check("last_name", "Last name", before.last_name, p.last_name);
    check("email", "Email", before.email, p.email, (a, b) => a.toLowerCase() === b.toLowerCase());
    check("phone", "Phone", before.phone, p.phone, (a, b) => a.replace(/\D/g, "") === b.replace(/\D/g, ""));
    for (const f of fields) check(`field:${f.id}`, f.name, before.field_values[f.id], p.field_values[f.id]);

    if (changes.length) {
      result.push({ slug: p.slug, name: `${before.first_name} ${before.last_name}`.trim(), changes });
    }
  }
  return result;
}

/**
 * Removes the changes the admin unticked in the preview, so those values stay
 * as they are. `rejected` maps a player's slug to the change keys to skip.
 */
export function dropRejected(players: ImportedPlayer[], rejected: Record<string, string[]>): ImportedPlayer[] {
  return players.map((p) => {
    const skip = new Set(rejected[p.slug] ?? []);
    if (p.isNew || !skip.size) return p;
    const next: ImportedPlayer = { ...p, field_values: { ...p.field_values } };
    for (const key of skip) {
      if (key.startsWith("field:")) delete next.field_values[key.slice(6)];
      else if (key === "first_name" || key === "last_name" || key === "email" || key === "phone") delete next[key];
    }
    return next;
  });
}
