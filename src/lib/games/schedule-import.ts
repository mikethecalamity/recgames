/**
 * A season's schedule (and scores) from a CSV, one row per game. With a header row, the columns are:
 *
 *   Date, Time, Venue, Court, Type, Home, Away, Status, then the sport's scores
 *
 * Sports scored by sets take one column per set holding "17-25" ("Set 1", "Set 2", …), "Set 1 home, Set 1 away, …", or
 * one Score cell ("25-20, 18-25, 15-11", home first); one-score sports take "Home score, Away score" (or Score "3-2").
 * A file without a header row is read from its data, and the columns found are returned for the admin to confirm.
 * "Match", "Game" or "Regular" in Type is the regular season, and so is "Exhibition", which doesn't count; anything else names a playoff bracket.
 * Nothing is guessed: what the file leaves open is asked, and what it contradicts is an error with its line. Pure.
 */
import { parseCsvLines } from "../csv";
import { editDistance } from "../name-match";
import type { Sport } from "./sports";
import type { SetScore, Side } from "./sets";
import { isDate, weekday } from "./dates";

export type GameStatus = "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";

export interface ImportedGame {
  /** 1-based line in the file */
  line: number;
  date: string;
  /** 24-hour "HH:MM" */
  time: string;
  venue: string;
  court: string;
  home: string;
  away: string;
  status: GameStatus;
  sets: SetScore[];
  forfeitWinner: Side | null;
  /** The playoff bracket (or round) the file names; null = regular season */
  bracket: string | null;
  /** A playoff game written 1-0 or 0-1: who won is known, the points aren't */
  winnerOnly: boolean;
  /** A regular-season game that doesn't count in the standings */
  exhibition?: boolean;
}

export type Issue = { line: number; message: string };

export const ROLES = {
  date: "Date",
  time: "Time",
  court: "Court",
  venue: "Venue",
  type: "Type (match or bracket)",
  home: "Team 1 (home)",
  away: "Team 2 (away)",
  status: "Status",
  set: 'Set score ("17-25")',
  score: "All the scores in one cell",
  homeScore: "Home score",
  awayScore: "Away score",
  forfeitedBy: "Forfeited by",
  winner: "Winner",
  skip: "Don't read",
} as const;
export type Role = keyof typeof ROLES;

export interface ColumnGuess {
  /** 0-based */
  index: number;
  role: Role;
  sample: string;
}

export interface ScheduleImport {
  /** Regular-season games */
  games: ImportedGame[];
  playoffs: ImportedGame[];
  errors: Issue[];
  warnings: Issue[];
  /** Some dates have no year, and none was given */
  needsYear: boolean;
  /** A date that could be read month first or day first, when nothing in the file settles it */
  needsOrder: string | null;
  /** For a file with no header row: what each column was taken to be */
  columns: ColumnGuess[] | null;
  /** Type values that are nearly "Match" and haven't been answered (read as matches until then) */
  unsureTypes: string[];
}

export interface ScheduleOptions {
  /** Answers for those: lowercase Type → "match" or "bracket" */
  types?: Record<string, string>;
  /** The year the season starts, for dates without one */
  year?: number;
  dayFirst?: boolean;
  /** The admin's corrections to a headerless file's columns */
  columns?: Record<number, string>;
  /** Today in the league's time zone, for "results in the future" and "past games with no score" */
  today?: string;
}

export const MAX_GAMES = 1000;
export const MAX_TEAM_NAME = 100;
const MAX_COLUMNS = 40;

type HeaderRole = Role | "marker" | "round" | "setHome" | "setAway";

const HEADERS: Partial<Record<HeaderRole, readonly string[]>> = {
  date: ["date", "game date", "match date"],
  time: ["time", "start time", "start", "game time", "match time"],
  venue: ["venue", "location", "facility", "site"],
  court: ["court", "field", "court/field", "field/court", "diamond", "pitch", "rink", "lane", "surface"],
  home: ["home", "home team", "team 1", "team1"],
  away: ["away", "away team", "visitor", "visitors", "visiting team", "team 2", "team2"],
  status: ["status", "game status"],
  score: ["score", "scores", "set scores", "result"],
  homeScore: ["home score", "score home", "home points", "home goals", "home runs", "team 1 score", "team1 score", "score 1"],
  awayScore: ["away score", "score away", "away points", "away goals", "away runs", "team 2 score", "team2 score", "score 2"],
  forfeitedBy: ["forfeit", "forfeited by", "forfeit by"],
  winner: ["winner", "winning team"],
  marker: ["playoff", "playoffs", "bracket"],
  type: ["type", "game type", "round type", "stage"],
  round: ["round"],
};

/** The lowest score that could win a set, so "2-1" (sets won) isn't saved as points */
const MIN_SET_WIN: Record<string, number> = {
  volleyball: 8,
  pickleball: 7,
  "table-tennis": 7,
  badminton: 8,
  cornhole: 8,
  tennis: 4,
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const PLAYOFF = /playoff|bracket|final|semi|championship|consolation|toilet|elimination/i;
const REGULAR = /^(|match|game|regular|regular season|league)$/i;
const EXHIBITION = /^(exhibition|friendly|scrimmage|pre-?season)( (match|game))?$/i;
const NOT = /^(|no|n|false|0|-)$/i;

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
/** What a spreadsheet makes of a score typed as 15-11: a date or a time */
const MANGLED = new RegExp(
  `^(\\d{1,2}[-/ ]${MONTH}([-/ ]\\d{2,4})?|${MONTH}[-/ ]\\d{1,4}|\\d{1,2}/\\d{1,2}(/\\d{2,4})?|\\d{4}-\\d{1,2}-\\d{1,2}|([01]?\\d|2[0-3]):[0-5]\\d(:\\d{2})?( ?[ap]\\.?m\\.?)?)$`,
  "i",
);
const mangled = (where: string, cell: string) =>
  `${where}: "${cell.slice(0, 20)}" looks like a score your spreadsheet turned into a date or time. Format that column as text, type the score again and export.`;

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");
const DAY = 86_400_000;

interface ReadDate {
  y: number | null;
  m: number;
  d: number;
  dow: number | null;
  /** Written 5/1: m is the first number, which may turn out to be the day */
  slash?: boolean;
}

/** What a date cell says. null = not a date. */
function readDate(raw: string): ReadDate | null {
  let s = raw.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  let dow: number | null = null;
  const day = s.match(/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s+/);
  if (day) {
    dow = DAYS.indexOf(day[1]);
    s = s.slice(day[0].length);
  }
  const year = (v: string | undefined) => (v === undefined ? null : v.length === 2 ? 2000 + Number(v) : Number(v));
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3)) + 1;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]), dow };
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/)))
    return { y: year(m[3]), m: Number(m[1]), d: Number(m[2]), dow, slash: true };
  if ((m = s.match(/^([a-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))?$/)) && month(m[1]))
    return { y: year(m[3]), m: month(m[1]), d: Number(m[2]), dow };
  if ((m = s.match(/^(\d{1,2})[ -]([a-z]{3,9})\.?(?:[ ,-]+(\d{4}|\d{2}))?$/)) && month(m[2]))
    return { y: year(m[3]), m: month(m[2]), d: Number(m[1]), dow };
  return null;
}

/** "7:00 PM", "7pm", "19:00" → "19:00". A bare "7:00" could be morning or evening: null. */
export function readTime(raw: string): string | null {
  const m = raw
    .toLowerCase()
    .replace(/\./g, "")
    .match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(a|p|am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3].startsWith("p") ? 12 : 0);
  } else if (m[2] === undefined || h > 23 || (h > 0 && h < 12 && !m[1].startsWith("0"))) return null;
  return `${pad(h)}:${pad(min)}`;
}

const pair = (s: string): SetScore | null => {
  const m = s.match(/^(\d{1,3})\s*[-–:]\s*(\d{1,3})$/);
  return m ? { home: Number(m[1]), away: Number(m[2]) } : null;
};
const pairList = (s: string) =>
  s
    .split(/[,;/]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(pair);
/** "25-20" or "25-20, 18-25" (never a date: those have three numbers) */
const looksLikeScore = (s: string) => /^\d{1,3}\s*[-–:]\s*\d{1,3}(\s*[,;]\s*\d{1,3}\s*[-–:]\s*\d{1,3})*$/.test(s) && !readTime(s);

/** What each column of a file without a header row holds, worked out from the cells. */
function detectColumns(rows: string[][], width: number, sport: Sport): Role[] {
  const cells = Array.from({ length: width }, (_, i) => rows.map((r) => clean(r[i])).filter(Boolean));
  const roles: Role[] = Array(width).fill("skip");
  const most = (list: string[], test: (s: string) => unknown) => list.length > 0 && list.filter((s) => test(s)).length >= list.length * 0.8;
  const claim = (role: Role, test: (list: string[], i: number) => boolean) => {
    if (roles.includes(role)) return;
    const i = cells.findIndex((list, n) => roles[n] === "skip" && test(list, n));
    if (i >= 0) roles[i] = role;
  };
  claim("date", (l) => most(l, readDate));
  claim("time", (l) => most(l, readTime));
  cells.forEach((l, i) => {
    if (roles[i] !== "skip") return;
    if (sport.scoring === "sets") {
      if (most(l, (s) => looksLikeScore(s) || MANGLED.test(s))) roles[i] = "set";
    } else if (most(l, looksLikeScore)) roles[i] = "score";
  });
  // A set nobody has played yet keeps its place among the others
  const first = roles.indexOf("set");
  for (let i = first + 1; first >= 0 && i < roles.lastIndexOf("set"); i++) if (roles[i] === "skip" && !cells[i].length) roles[i] = "set";
  claim("court", (l) => most(l, (s) => /^(court|field|diamond|pitch|rink|lane|table|ct)\b/i.test(s)));
  claim("type", (l) => l.length > 0 && l.filter((s) => REGULAR.test(s) || EXHIBITION.test(s) || PLAYOFF.test(s)).length >= l.length * 0.6);

  // The two team columns share the most names
  const text = cells.flatMap((l, i) => (roles[i] === "skip" && l.length && !most(l, (s) => /^\d+$/.test(s)) ? [i] : []));
  let best: [number, number] | null = null;
  let shared = -1;
  for (const [n, a] of text.entries()) {
    for (const b of text.slice(n + 1)) {
      const other = new Set(cells[b]);
      const count = [...new Set(cells[a])].filter((x) => other.has(x)).length;
      if (count > shared) [best, shared] = [[a, b], count];
    }
  }
  if (best) {
    roles[best[0]] = "home";
    roles[best[1]] = "away";
  }
  const numeric = (l: string[]) => most(l, (s) => /^\d{1,3}$/.test(s));
  const teamsEnd = best ? best[1] : width;
  // Two number columns after the teams are the scores, before anything takes one for a court
  if (sport.scoring === "score" && !roles.includes("score")) {
    const numbers = cells.flatMap((l, i) => (roles[i] === "skip" && i > teamsEnd && numeric(l) ? [i] : []));
    if (numbers.length === 2) [roles[numbers[0]], roles[numbers[1]]] = ["homeScore", "awayScore"];
  }
  claim("court", (l, i) => l.length > 0 && new Set(l).size <= 12 && l.every((s) => s.length <= 20) && !(i > teamsEnd && numeric(l)));
  claim("venue", (l) => l.length > 0 && new Set(l).size <= 5 && !most(l, (s) => /^\d+$/.test(s)));
  return roles;
}

export function parseScheduleCsv(text: string, sport: Sport, opts: ScheduleOptions = {}): ScheduleImport {
  const out: ScheduleImport = {
    games: [],
    playoffs: [],
    errors: [],
    warnings: [],
    needsYear: false,
    needsOrder: null,
    columns: null,
    unsureTypes: [],
  };
  const fail = (line: number, message: string) => void out.errors.push({ line, message });
  const warn = (line: number, message: string) => void out.warnings.push({ line, message });
  const all = parseCsvLines(text);
  if (!all.length) {
    fail(1, "The file is empty.");
    return out;
  }
  const first = all[0].cells.map((h) => clean(h).toLowerCase().replace(/_/g, " "));
  const headerless = first.some((c) => readDate(c)); // a header row never holds a date
  const rows = headerless ? all : all.slice(1);
  if (!rows.length) {
    fail(all[0].line, "The file has no games under the header.");
    return out;
  }
  if (rows.length > MAX_GAMES) {
    fail(1, `That's more than ${MAX_GAMES} games.`);
    return out;
  }
  const width = Math.max(...all.map((r) => r.cells.length));
  if (width > MAX_COLUMNS) {
    fail(1, `That's more than ${MAX_COLUMNS} columns.`);
    return out;
  }

  // ------------------------------------------------------------------------------------------------ columns
  const col: Partial<Record<HeaderRole, number>> = {};
  const setSingles: number[] = [];
  const setPairs: { home: number; away: number }[] = [];
  const unread: number[] = [];
  const sets = sport.scoring === "sets";
  if (headerless) {
    const guessed = detectColumns(
      rows.map((r) => r.cells),
      width,
      sport,
    );
    out.columns = guessed.map((role, index) => {
      const asked = opts.columns?.[index];
      const chosen = asked && Object.hasOwn(ROLES, asked) ? (asked as Role) : role;
      return { index, role: chosen, sample: clean(rows.find((r) => clean(r.cells[index]))?.cells[index]).slice(0, 40) };
    });
    for (const { index, role } of out.columns) {
      if (role === "set") setSingles.push(index);
      else if (role === "skip") unread.push(index);
      else if (col[role] === undefined) col[role] = index;
      else fail(1, `Two columns are set to ${ROLES[role]}.`);
    }
  } else {
    const twice = first.find((h, i) => h && first.indexOf(h) !== i);
    if (twice) fail(1, `Two columns are called "${clean(all[0].cells[first.indexOf(twice)])}". Give each its own name.`);
    first.forEach((h, i) => {
      const known = (Object.keys(HEADERS) as HeaderRole[]).find((k) => HEADERS[k]!.includes(h) && col[k] === undefined);
      if (known) return void (col[known] = i);
      const single = h.match(/^(?:set|game) ?(\d)(?: score)?$/);
      const a = h.match(/^(?:set|game) ?(\d) ?-? ?(home|away|team ?1|team ?2)$/);
      const b = h.match(/^(home|away|team ?1|team ?2) (?:set|game) ?(\d)$/);
      const n = Number(a?.[1] ?? b?.[2]);
      const side = a?.[2] ?? b?.[1];
      if (sets && single && Number(single[1]) >= 1) {
        if (setSingles[Number(single[1]) - 1] !== undefined) fail(1, `Two columns are set ${single[1]}.`);
        setSingles[Number(single[1]) - 1] = i;
      } else if (sets && n >= 1 && side) {
        const s = (setPairs[n - 1] ??= { home: -1, away: -1 });
        const which = /home|1/.test(side) ? "home" : "away";
        if (s[which] >= 0) fail(1, `Two columns are set ${n} ${which}.`);
        s[which] = i;
      } else unread.push(i);
    });
  }
  for (const [k, label] of [
    ["date", "Date"],
    ["time", "Time"],
    ["home", "Home"],
    ["away", "Away"],
  ] as const)
    if (col[k] === undefined) fail(1, headerless ? `Say which column is the ${label}.` : `Add a ${label} column.`);
  if ([...setPairs.keys()].some((i) => !setPairs[i] || setPairs[i].home < 0 || setPairs[i].away < 0))
    fail(1, "Every set needs both a home and an away column, starting at set 1.");
  if ([...setSingles.keys()].some((i) => setSingles[i] === undefined)) fail(1, "The set columns have to start at set 1 with none missing.");
  if (setSingles.length && setPairs.length) fail(1, "Use one column per set, or a home and an away column per set, not both.");
  if (sets && (col.homeScore !== undefined || col.awayScore !== undefined))
    fail(1, 'This sport is scored by sets: use one column per set ("Set 1" holding 17-25), or one Score column.');
  if ((col.homeScore === undefined) !== (col.awayScore === undefined)) fail(1, "Scores need both a Home score and an Away score column.");
  // A column left unread must not be holding scores
  for (const i of unread) {
    const values = rows.map((r) => clean(r.cells[i])).filter(Boolean);
    const name = headerless ? `Column ${i + 1}` : `The "${clean(all[0].cells[i])}" column`;
    const numbers = values.length > 0 && values.every((v) => /^\d{1,3}$/.test(v));
    // A week or game counter comes before the teams and only goes up
    const counter = numbers && i < (col.away ?? width) && values.every((v, n) => !n || Number(v) >= Number(values[n - 1]));
    const scorish = headerless ? numbers && !counter : numbers && /set|game ?\d|score|result|pts|points/i.test(first[i] ?? "");
    if (values.some(looksLikeScore) || scorish) fail(1, `${name} looks like scores, but it isn't read. Name it or remove it.`);
    else if (values.length && !headerless) warn(1, `${name} isn't used.`);
  }
  if (out.errors.length) return out;

  // ------------------------------------------------------------------------------------------------ dates
  const get = (cells: string[], k: HeaderRole) => (col[k] === undefined ? "" : clean(cells[col[k]]));
  const dates = rows.map((r) => readDate(get(r.cells, "date")));
  const slashes = dates.flatMap((d) => (d?.slash ? [d] : []));
  const dayShown = slashes.some((d) => d.m > 12);
  const monthShown = slashes.some((d) => d.d > 12);
  if (dayShown && monthShown) fail(1, "The dates mix day/month and month/day. Write them all one way, like 2027-01-05.");
  let dayFirst = dayShown && !monthShown;
  if (!dayShown && !monthShown && slashes.some((d) => d.m !== d.d)) {
    if (opts.dayFirst === undefined) {
      out.needsOrder = get(rows[dates.findIndex((d) => d?.slash && d.m !== d.d)].cells, "date");
      fail(1, "Say whether the dates are month first or day first.");
      return out;
    }
    dayFirst = opts.dayFirst;
  }
  if (dayFirst) for (const d of slashes) [d.m, d.d] = [d.d, d.m];

  // Dates without a year get the one that makes the season a single run, wherever their rows are
  const full = dates.flatMap((d) => (d && d.y !== null ? [Date.UTC(d.y, d.m - 1, d.d)] : []));
  const loose = dates.flatMap((d) => (d && d.y === null ? [d] : []));
  const unclear = new Set<ReadDate>();
  if (loose.length && full.length) {
    const years = [...new Set(full.map((t) => new Date(t).getUTCFullYear()))].flatMap((y) => [y - 1, y, y + 1]);
    for (const d of loose) {
      const near = (y: number) => Math.min(...full.map((t) => Math.abs(Date.UTC(y, d.m - 1, d.d) - t)));
      const y = years.reduce((a, b) => (near(b) < near(a) ? b : a));
      if (near(y) > 120 * DAY) unclear.add(d);
      else d.y = y;
    }
  } else if (loose.length) {
    const doy = (d: ReadDate) => (Date.UTC(2000, d.m - 1, d.d) - Date.UTC(2000, 0, 1)) / DAY;
    const days = [...new Set(loose.map(doy))].sort((a, b) => a - b);
    const gaps = days.map((v, i) => (v - days[(i || days.length) - 1] + 366) % 366 || 366);
    const widest = Math.max(...gaps);
    // A season has one long break; two of about the same length leave the start open
    const second = [...gaps].sort((a, b) => b - a)[1] ?? 0;
    if (widest < 120 || second > widest * 0.6) fail(1, "These dates are spread over most of a year. Write the year with each date.");
    else if (!opts.year) out.needsYear = true;
    else {
      const start = days[gaps.indexOf(widest)];
      for (const d of loose) d.y = opts.year + (doy(d) < start ? 1 : 0);
    }
  }
  if (out.needsYear) {
    fail(1, "Some dates have no year. Say which year the season starts.");
    return out;
  }

  // ------------------------------------------------------------------------------------------------ rows
  const skipped = { byes: 0, tbd: 0, off: 0 };
  let zeros = 0;
  rows.forEach(({ line, cells }, index) => {
    const value = (k: HeaderRole) => get(cells, k);
    const type = value("type");
    const marker = value("marker");
    const round = value("round");
    // "Mtach" is probably a match, but that's the admin's call
    const low = type.toLowerCase();
    const exhibition = EXHIBITION.test(type);
    const nearMatch =
      !exhibition &&
      !REGULAR.test(type) &&
      !PLAYOFF.test(type) &&
      ["match", "game", "regular"].some((w) => editDistance(low, w) <= (w.length > 4 ? 2 : 1));
    const answer = nearMatch ? opts.types?.[low] : undefined;
    if (nearMatch && answer !== "match" && answer !== "bracket" && !out.unsureTypes.includes(type)) out.unsureTypes.push(type);
    const plain = exhibition || REGULAR.test(type) || (nearMatch && answer !== "bracket");
    const bracket = !NOT.test(marker)
      ? /^(yes|y|x|true|1)$/i.test(marker)
        ? type && !REGULAR.test(type)
          ? type
          : "Playoffs"
        : marker
      : !plain
        ? type
        : PLAYOFF.test(round)
          ? round
          : null;
    const home = value("home");
    const away = value("away");
    if (/^bye$/i.test(home) || /^bye$/i.test(away)) return void skipped.byes++;
    if (bracket && (!home || !away || /^(tbd|tba)$/i.test(home) || /^(tbd|tba)$/i.test(away))) return void skipped.tbd++;
    if (!home || !away) return fail(line, "A game needs a home and an away team.");
    if (/^(tbd|tba)$/i.test(home) || /^(tbd|tba)$/i.test(away)) return fail(line, "Both teams have to be known (not TBD).");
    if (home.toLowerCase() === away.toLowerCase()) return fail(line, `${home} can't play itself.`);
    if (home.length > MAX_TEAM_NAME || away.length > MAX_TEAM_NAME) return fail(line, "That team name is too long.");
    if ((bracket?.length ?? 0) > 60) return fail(line, "That bracket name is too long.");

    const rawDate = value("date").slice(0, 40);
    const d = dates[index];
    if (!d) return fail(line, `"${rawDate}" isn't a date I can read. Use 2027-01-05, 1/5/2027 or Jan 5.`);
    if (unclear.has(d)) return fail(line, `"${rawDate}": which year? Write it with the date.`);
    const date = `${d.y}-${pad(d.m)}-${pad(d.d)}`;
    if (!isDate(date) || d.y! < 2000 || d.y! > 2100) return fail(line, `"${rawDate}" isn't a real date.`);
    if (d.dow !== null && weekday(date) !== d.dow) return fail(line, `"${rawDate}": ${date} isn't that day of the week.`);

    const time = readTime(value("time"));
    if (!time) return fail(line, `"${value("time").slice(0, 20)}" isn't a clear time. Write 7:00 PM or 19:00.`);

    // Status words
    const word = value("status").toLowerCase();
    const sideOf = (v: string): Side | null => {
      const s = v.toLowerCase();
      return s === "home" || s === home.toLowerCase() ? "home" : s === "away" || s === away.toLowerCase() ? "away" : null;
    };
    const other = (s: Side): Side => (s === "home" ? "away" : "home");
    const forfeit = word.match(/^(?:(home|away) )?forfeit(?:ed)?$/);
    const off = /^cancell?ed$|^cancel$/.test(word) ? "cancelled" : word === "postponed" ? "postponed" : null;
    const planned = /^(scheduled|upcoming)$/.test(word);
    const done = /^(final|played|complete|completed)$/.test(word);
    if (word && !forfeit && !off && !planned && !done)
      return fail(
        line,
        `"${value("status").slice(0, 30)}" isn't a status I can read. Use Final, Scheduled, Cancelled, Postponed, "Home forfeit" or "Away forfeit" (the side that forfeited).`,
      );

    // Scores
    let scores: SetScore[] = [];
    const cell = /^[-–:]$/.test(value("score")) ? "" : value("score");
    if (MANGLED.test(cell)) return fail(line, mangled("Score", cell));
    const fromCell = cell ? pairList(cell) : [];
    if (cell && (!fromCell.length || fromCell.some((p) => !p)))
      return fail(line, `"${cell.slice(0, 40)}" isn't a score. Write it like 25-20, 18-25 (home first).`);
    const columns: (string | SetScore | null)[] = setSingles.length
      ? setSingles.map((i) => clean(cells[i]))
      : setPairs.length
        ? setPairs.map((s) => [clean(cells[s.home]), clean(cells[s.away])].join("-"))
        : col.homeScore !== undefined
          ? [`${value("homeScore")}-${value("awayScore")}`]
          : [];
    for (const [n, raw] of (columns as string[]).entries()) {
      if (/^\s*[-–:]?\s*$/.test(raw)) continue;
      if (setSingles.length && MANGLED.test(raw))
        return fail(line, mangled(headerless ? `Column ${setSingles[n] + 1}` : `Set ${n + 1}`, raw));
      const p = pair(raw);
      if (!p) return fail(line, `"${raw.slice(0, 20)}" isn't a score for both teams. Write it like 17-25.`);
      if (n !== scores.length) return fail(line, "A set is blank before a set with a score.");
      scores.push(p);
    }
    if (fromCell.length) {
      const list = fromCell as SetScore[];
      if (!scores.length) scores = list;
      else {
        // A summary cell next to the set columns has to agree with them: the same scores, or the sets each won
        const tally = { home: scores.filter((s) => s.home > s.away).length, away: scores.filter((s) => s.away > s.home).length };
        const same =
          JSON.stringify(list) === JSON.stringify(scores) || (list.length === 1 && JSON.stringify(list[0]) === JSON.stringify(tally));
        if (!same) return fail(line, "The score columns don't agree with each other.");
      }
    }
    if (!sets && scores.length > 1) return fail(line, "This sport has one score a game.");
    // Spreadsheets fill unplayed games and sets with 0-0
    if (sets) while (scores.length && !scores.at(-1)!.home && !scores.at(-1)!.away) scores.pop();
    else if (!done && scores.length && !scores[0].home && !scores[0].away) {
      scores = [];
      zeros++;
    }

    // Who won, as the Winner column has it
    const named = NOT.test(value("winner")) ? "" : value("winner");
    const winner = named ? sideOf(named) : null;
    const tie = /^(tie|tied|draw)$/i.test(named);
    if (named && !winner && !tie) return fail(line, `"${named.slice(0, 40)}" in Winner isn't one of the two teams.`);
    const leader = (): Side | null => {
      const home = sets ? scores.filter((s) => s.home > s.away).length : (scores[0]?.home ?? 0);
      const away = sets ? scores.filter((s) => s.away > s.home).length : (scores[0]?.away ?? 0);
      return home > away ? "home" : away > home ? "away" : null;
    };

    let status: GameStatus = scores.length ? "final" : "scheduled";
    let forfeitWinner: Side | null = null;
    const by = NOT.test(value("forfeitedBy")) ? "" : value("forfeitedBy");
    if (forfeit || by) {
      if (word && !forfeit) return fail(line, "The Status and Forfeited by columns disagree.");
      const said = forfeit?.[1] as Side | undefined;
      const column = by ? sideOf(by) : null;
      if (by && !column) return fail(line, `"${by.slice(0, 40)}" in Forfeited by isn't one of the two teams.`);
      if (said && column && said !== column) return fail(line, "The Status and Forfeited by columns disagree.");
      const loser = said ?? column ?? (winner ? other(winner) : null);
      if (!loser) return fail(line, 'Say who forfeited: Status "Home forfeit" or "Away forfeit", or a "Forfeited by" column.');
      forfeitWinner = other(loser);
      if (tie || (winner && winner !== forfeitWinner)) return fail(line, "The Winner column disagrees with the forfeit.");
      if (scores.length) {
        if (leader() && leader() !== forfeitWinner) return fail(line, "The score says the team that forfeited won.");
        warn(line, "A forfeit's score isn't kept.");
      }
      status = "forfeit";
      scores = [];
    } else if (off) {
      if (scores.length || named) return fail(line, `A ${off} game can't have a result.`);
      status = off;
    } else {
      if (planned && scores.length) return fail(line, "The status says it isn't played yet, but there's a score.");
      if (done && !scores.length) return fail(line, "A final game needs its score.");
      if (named && !scores.length) return fail(line, "There's a winner but no score.");
      if (named && (tie ? leader() !== null : winner !== leader())) return fail(line, "The Winner column disagrees with the score.");
    }
    const one = scores.length === 1 ? scores[0] : null;
    const winnerOnly = !!bracket && sets && !!one && one.home + one.away === 1;
    // Sets won look like this: the whole result in one small pair. A low set among real ones is a set cut short.
    const min = MIN_SET_WIN[sport.key];
    const tally = scores.length > 0 && (one ? Math.max(one.home, one.away) < min : scores.every((s) => Math.max(s.home, s.away) <= 1));
    if (min && tally && !winnerOnly) return fail(line, "Those look like sets won, not points. Give each set's points, like 25-20.");

    const venue = value("venue");
    const court = value("court");
    if (venue.length > 100 || court.length > 60) return fail(line, "That venue name is too long.");
    const game = {
      line,
      date,
      time,
      venue,
      court,
      home,
      away,
      status,
      sets: scores,
      forfeitWinner,
      bracket,
      winnerOnly,
      ...(exhibition && !bracket && { exhibition }),
    };
    (bracket ? out.playoffs : out.games).push(game);
  });

  // ------------------------------------------------------------------------------------------------ the whole file
  if (skipped.byes) warn(1, `${skipped.byes} bye row${skipped.byes === 1 ? " is" : "s are"} left out.`);
  if (skipped.tbd) warn(1, `${skipped.tbd} playoff row${skipped.tbd === 1 ? "" : "s"} without both teams yet: left out.`);
  if (zeros) warn(1, `${zeros} game${zeros === 1 ? "" : "s"} at 0-0 read as not played yet. Mark one Final if it really ended 0-0.`);
  const every = [...out.games, ...out.playoffs];
  if (every.length && every.every((g) => g.time < "12:00"))
    warn(1, "Every game is in the morning. If they're evening games, write 19:00 or 7:00 PM.");
  if (opts.today) {
    const early = every.find((g) => g.date > opts.today! && (g.status === "final" || g.status === "forfeit"));
    if (early) warn(early.line, "This game is in the future but already has a result. Check the date.");
    const missed = every.filter((g) => g.date < opts.today! && g.status === "scheduled");
    if (missed.length) warn(missed[0].line, `${missed.length} past game${missed.length === 1 ? " has" : "s have"} no score.`);
  }
  // A team can't be in two games at once
  const busy = new Map<string, number>();
  for (const g of every) {
    for (const t of [g.home, g.away]) {
      const key = `${g.date} ${g.time} ${t.toLowerCase()}`;
      const at = busy.get(key);
      // A second final can carry the first one's time
      if (at !== undefined && !g.bracket) fail(g.line, `${t} already plays at this time on line ${at}.`);
      else busy.set(key, g.line);
    }
  }
  const span = every.map((g) => g.date).sort();
  if (span.length && Date.parse(span.at(-1)!) - Date.parse(span[0]) > 364 * DAY)
    fail(1, `The dates run from ${span[0]} to ${span.at(-1)}, more than a year. Check the years.`);
  if (!out.games.length && !out.errors.length) fail(1, "There are no regular-season games in the file.");
  return out;
}

/** Two made-up weeks: the first played, the second not yet. */
export function exampleScheduleCsv(scoring: Sport["scoring"]): string {
  const scores = scoring === "sets" ? "Set 1,Set 2,Set 3" : "Home score,Away score";
  const won = scoring === "sets" ? "25-20,18-25,25-19" : "3,1";
  const lost = scoring === "sets" ? "21-25,17-25,25-23" : "0,2";
  const none = scoring === "sets" ? ",," : ",";
  return [
    `Date,Time,Venue,Type,Home,Away,${scores}`,
    `2027-01-05,7:00 PM,Northside Gym Court 1,Match,Net Gains,Spike Lee,${won}`,
    `2027-01-05,8:15 PM,Northside Gym Court 1,Match,Sand Crabs,Block Party,${lost}`,
    `2027-01-12,7:00 PM,Northside Gym Court 1,Match,Net Gains,Sand Crabs,${none}`,
    `2027-01-12,8:15 PM,Northside Gym Court 1,Match,Spike Lee,Block Party,${none}`,
    "",
  ].join("\n");
}

export const EXAMPLE_TEAMS_CSV = `Team,First name,Last name,Captain
Net Gains,Maya,Okafor,yes
Net Gains,Leo,Brandt,
Spike Lee,Priya,Nair,yes
Sand Crabs,Noor,Haddad,yes
Block Party,Owen,Vance,yes
`;
