/**
 * Teams and rosters from a CSV (or cells pasted from a spreadsheet): one row per player.
 *
 *   Team, First name, Last name, Email, Phone, Captain, Division
 *
 * Only Team and a name are required. "Name" works in place of first and last name. Captain is yes/y/x/1/true.
 * Pure: the import page shows the result for review, then saves it.
 */
import { parseCsv } from "../csv";

export interface ImportedPlayer {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  captain: boolean;
  /** 1-based line in the file, for messages */
  line: number;
}

export interface ImportedTeam {
  name: string;
  division: string | null;
  players: ImportedPlayer[];
}

export interface TeamImport {
  teams: ImportedTeam[];
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
}

const COLUMNS = {
  team: ["team", "team name"],
  first: ["first name", "first", "firstname", "given name"],
  last: ["last name", "last", "lastname", "surname", "family name"],
  name: ["name", "player", "player name", "full name"],
  email: ["email", "email address", "e-mail"],
  phone: ["phone", "phone number", "mobile", "cell"],
  captain: ["captain", "is captain", "capt"],
  division: ["division", "div", "pool"],
} as const;

const YES = new Set(["yes", "y", "x", "1", "true", "captain", "c"]);

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Digits only, with a leading 1 dropped from 11-digit US numbers; null if it isn't a phone number. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return ten.length === 10 ? ten : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseTeamCsv(text: string): TeamImport {
  const out: TeamImport = { teams: [], errors: [], warnings: [] };
  const rows = parseCsv(text);
  if (!rows.length) {
    out.errors.push({ line: 1, message: "The file is empty." });
    return out;
  }
  const header = rows[0].map((h) => clean(h).toLowerCase());
  const col = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, names]) => [k, header.findIndex((h) => (names as readonly string[]).includes(h))]),
  ) as Record<keyof typeof COLUMNS, number>;

  if (col.team < 0) out.errors.push({ line: 1, message: "Add a Team column." });
  if (col.first < 0 && col.name < 0) out.errors.push({ line: 1, message: "Add a First name column (or a Name column)." });
  if (out.errors.length) return out;

  const byName = new Map<string, ImportedTeam>();
  const seenPlayer = new Map<string, number>();
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const get = (k: keyof typeof COLUMNS) => (col[k] >= 0 ? clean(row[col[k]]) : "");
    const teamName = get("team");
    let first = get("first");
    let last = get("last");
    if (!first && get("name")) {
      const parts = get("name").split(" ");
      first = parts[0];
      last = parts.slice(1).join(" ");
    }
    if (!teamName) return void out.errors.push({ line, message: "Missing a team name." });
    if (!first) return void out.errors.push({ line, message: "Missing the player's name." });

    const rawEmail = get("email");
    const email = rawEmail ? rawEmail.toLowerCase() : null;
    if (email && !EMAIL.test(email)) out.warnings.push({ line, message: `"${rawEmail}" doesn't look like an email, so it was left out.` });
    const rawPhone = get("phone");
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !phone) out.warnings.push({ line, message: `"${rawPhone}" isn't a 10-digit phone number, so it was left out.` });

    const who = `${first} ${last}`.trim().toLowerCase();
    if (seenPlayer.has(who)) {
      out.warnings.push({ line, message: `${first} ${last} is also on line ${seenPlayer.get(who)}. Same person?`.replace("  ", " ") });
    } else seenPlayer.set(who, line);

    const key = teamName.toLowerCase();
    let team = byName.get(key);
    const division = get("division") || null;
    if (!team) {
      team = { name: teamName, division, players: [] };
      byName.set(key, team);
      out.teams.push(team);
    } else if (division && team.division && division !== team.division) {
      out.errors.push({ line, message: `${teamName} is listed in two divisions (${team.division} and ${division}).` });
    } else if (division && !team.division) team.division = division;

    team.players.push({
      firstName: first,
      lastName: last,
      email: email && EMAIL.test(email) ? email : null,
      phone,
      captain: YES.has(get("captain").toLowerCase()),
      line,
    });
  });

  for (const t of out.teams) {
    const captains = t.players.filter((p) => p.captain);
    if (captains.length > 1) out.warnings.push({ line: captains[1].line, message: `${t.name} has ${captains.length} captains.` });
  }
  return out;
}
