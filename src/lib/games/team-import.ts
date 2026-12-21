/**
 * Teams and rosters from a CSV (or cells pasted from a spreadsheet): one row per player.
 *
 *   Team, First name, Last name, Captain, Division
 *
 * Only Team is required: a row with no player just adds the team. "Name" works in place of first and last name. Captain
 * is yes/y/x/1/true. Players are linked to the organization's by name; contact info lives on the player, not here.
 * Pure: the import page shows the result for review, then saves it.
 */
import { parseCsvLines } from "../csv";

export interface ImportedPlayer {
  firstName: string;
  lastName: string;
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

export function parseTeamCsv(text: string): TeamImport {
  const out: TeamImport = { teams: [], errors: [], warnings: [] };
  const rows = parseCsvLines(text);
  if (!rows.length) {
    out.errors.push({ line: 1, message: "The file is empty." });
    return out;
  }
  const header = rows[0].cells.map((h) => clean(h).toLowerCase());
  const col = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, names]) => [k, header.findIndex((h) => (names as readonly string[]).includes(h))]),
  ) as Record<keyof typeof COLUMNS, number>;

  if (col.team < 0) out.errors.push({ line: 1, message: "Add a Team column." });
  if (out.errors.length) return out;
  if (col.first < 0 && col.name < 0)
    out.warnings.push({ line: 1, message: "There's no First name or Name column, so only the teams are read." });
  if (col.email >= 0 || col.phone >= 0)
    out.warnings.push({ line: 1, message: "Email and phone aren't read here. Add them on the Players page." });

  const byName = new Map<string, ImportedTeam>();
  const seenPlayer = new Map<string, number>();
  rows.slice(1).forEach(({ line, cells: row }) => {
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
    if (!first && last) return void out.errors.push({ line, message: "Missing the player's first name." });

    const key = teamName.toLowerCase();
    let team = byName.get(key);
    const division = get("division") || null;
    if (!team) {
      team = { name: teamName, division, players: [] };
      byName.set(key, team);
      out.teams.push(team);
    } else if (division && team.division && division.toLowerCase() !== team.division.toLowerCase()) {
      out.errors.push({ line, message: `${teamName} is listed in two divisions (${team.division} and ${division}).` });
    } else if (division && !team.division) team.division = division;

    if (!first) return; // just the team

    const who = `${first} ${last}`.trim().toLowerCase();
    if (seenPlayer.has(who)) {
      out.warnings.push({ line, message: `${first} ${last} is also on line ${seenPlayer.get(who)}. Same person?`.replace("  ", " ") });
    } else seenPlayer.set(who, line);
    team.players.push({
      firstName: first,
      lastName: last,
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
