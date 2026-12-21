/**
 * A season's schedule (and scores) from a CSV, one row per game:
 *
 *   Date, Time, Venue, Court, Home, Away, Division, Status, then the sport's scores
 *
 * Sports scored by sets take "Set 1 home, Set 1 away, …" or one Score cell ("25-20, 18-25, 15-11", home first);
 * one-score sports take "Home score, Away score" (or Score "3-2"). A row without scores is a scheduled game.
 * Nothing is guessed: a date or time that could mean two things is an error with its line number. Pure.
 */
import { parseCsv } from "../csv";
import type { Scoring } from "./sports";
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
  division: string;
  status: GameStatus;
  sets: SetScore[];
  forfeitWinner: Side | null;
}

export type Issue = { line: number; message: string };

export interface ScheduleImport {
  games: ImportedGame[];
  errors: Issue[];
  warnings: Issue[];
  /** Some dates have no year, and none was given */
  needsYear: boolean;
}

export const MAX_GAMES = 1000;

const COLUMNS = {
  date: ["date", "game date", "match date"],
  time: ["time", "start time", "start", "game time", "match time"],
  venue: ["venue", "location", "facility", "site"],
  court: ["court", "field", "court/field", "field/court", "diamond", "pitch", "rink", "lane", "surface"],
  home: ["home", "home team", "team 1", "team1"],
  away: ["away", "away team", "visitor", "visitors", "visiting team", "team 2", "team2"],
  division: ["division", "div", "pool"],
  status: ["status", "game status"],
  score: ["score", "scores", "set scores", "result"],
  homeScore: ["home score", "score home", "home points", "home goals", "home runs", "team 1 score", "team1 score", "score 1"],
  awayScore: ["away score", "score away", "away points", "away goals", "away runs", "team 2 score", "team2 score", "score 2"],
  forfeitedBy: ["forfeit", "forfeited by", "forfeit by"],
  winner: ["winner", "winning team"],
  marker: ["playoff", "playoffs", "bracket"],
  stage: ["type", "game type", "round type", "stage", "round"],
} as const;
type Column = keyof typeof COLUMNS;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const PLAYOFF = /playoff|bracket|final|semi|championship|consolation|toilet|elimination/i;
const NOT = /^(|no|n|false|0|-|regular|regular season)$/i;

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const pad = (n: number) => String(n).padStart(2, "0");

/** What a date cell says: a full date, or month and day when the year isn't written. null = not a date. */
function readDate(raw: string): { y: number | null; m: number; d: number; dow: number | null } | null {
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
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/))) return { y: year(m[3]), m: Number(m[1]), d: Number(m[2]), dow };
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

export function parseScheduleCsv(text: string, scoring: Scoring, year?: number): ScheduleImport {
  const out: ScheduleImport = { games: [], errors: [], warnings: [], needsYear: false };
  const fail = (line: number, message: string) => void out.errors.push({ line, message });
  const rows = parseCsv(text);
  if (rows.length < 2) {
    fail(1, "The file has no games under the header.");
    return out;
  }
  if (rows.length - 1 > MAX_GAMES) {
    fail(1, `That's more than ${MAX_GAMES} games.`);
    return out;
  }
  const header = rows[0].map((h) => clean(h).toLowerCase().replace(/_/g, " "));
  const col: Partial<Record<Column, number>> = {};
  const setCols: { home: number; away: number }[] = [];
  header.forEach((h, i) => {
    const known = (Object.keys(COLUMNS) as Column[]).find((k) => (COLUMNS[k] as readonly string[]).includes(h) && col[k] === undefined);
    if (known) return void (col[known] = i);
    const a = h.match(/^(?:set|game) ?(\d) ?-? ?(home|away|team ?1|team ?2)$/);
    const b = h.match(/^(home|away|team ?1|team ?2) (?:set|game) ?(\d)$/);
    const n = Number(a?.[1] ?? b?.[2]);
    const side = a?.[2] ?? b?.[1];
    if (scoring === "sets" && n >= 1 && side) {
      const s = (setCols[n - 1] ??= { home: -1, away: -1 });
      s[/home|1/.test(side) ? "home" : "away"] = i;
    } else if (h) out.warnings.push({ line: 1, message: `The "${clean(rows[0][i])}" column isn't used.` });
  });
  for (const [k, label] of [
    ["date", "Date"],
    ["time", "Time"],
    ["home", "Home"],
    ["away", "Away"],
  ] as const)
    if (col[k] === undefined) fail(1, `Add a ${label} column.`);
  const sets = [...setCols];
  if (sets.length && [...sets.keys()].some((i) => !sets[i] || sets[i].home < 0 || sets[i].away < 0))
    fail(1, "Every set needs both a home and an away column, starting at set 1.");
  if (scoring === "sets" && (col.homeScore !== undefined || col.awayScore !== undefined))
    fail(1, 'This sport is scored by sets: use "Set 1 home, Set 1 away, …" or one Score column like "25-20, 18-25".');
  if ((col.homeScore === undefined) !== (col.awayScore === undefined)) fail(1, "Scores need both a Home score and an Away score column.");
  if (out.errors.length) return out;

  let lastYearless: { y: number; m: number } | null = null;
  let playoffs = 0;
  let firstPlayoff = 0;
  let byes = 0;
  rows.slice(1).forEach((row, i) => {
    const line = i + 2;
    const get = (k: Column) => (col[k] === undefined ? "" : clean(row[col[k]]));
    if ((col.marker !== undefined && !NOT.test(get("marker"))) || PLAYOFF.test(get("stage"))) {
      firstPlayoff ||= line;
      return void playoffs++;
    }
    const home = get("home");
    const away = get("away");
    if (/^bye$/i.test(home) || /^bye$/i.test(away)) return void byes++;
    if (!home || !away) return fail(line, "A game needs a home and an away team.");
    if (/^(tbd|tba)$/i.test(home) || /^(tbd|tba)$/i.test(away)) return fail(line, "Both teams have to be known (not TBD).");
    if (home.toLowerCase() === away.toLowerCase()) return fail(line, `${home} can't play itself.`);
    if (home.length > 100 || away.length > 100) return fail(line, "That team name is too long.");

    const rawDate = get("date");
    const d = readDate(rawDate);
    if (!d) return fail(line, `"${rawDate}" isn't a date I can read. Use 2027-01-05, 1/5/2027 or Jan 5.`);
    let y = d.y;
    if (y === null) {
      if (!year) return void (out.needsYear = true);
      // The year moves on only when the months wrap round (December, then January)
      y = lastYearless ? lastYearless.y + (lastYearless.m - d.m > 6 ? 1 : 0) : year;
      lastYearless = { y, m: d.m };
    }
    const date = `${y}-${pad(d.m)}-${pad(d.d)}`;
    if (!isDate(date) || y < 2000 || y > 2100) return fail(line, `"${rawDate}" isn't a real date.`);
    if (d.dow !== null && weekday(date) !== d.dow) return fail(line, `"${rawDate}": ${date} isn't that day of the week.`);

    const time = readTime(get("time"));
    if (!time) return fail(line, `"${get("time")}" isn't a clear time. Write 7:00 PM or 19:00.`);

    // Scores
    let scores: SetScore[] = [];
    const cell = get("score");
    const fromColumns =
      scoring === "sets" ? sets.map((s) => [clean(row[s.home]), clean(row[s.away])]) : [[get("homeScore"), get("awayScore")]];
    const filled = fromColumns.filter(([h, a]) => h || a);
    if (filled.length) {
      for (const [n, [h, a]] of fromColumns.entries()) {
        if (!h && !a) continue;
        if (!/^\d{1,3}$/.test(h) || !/^\d{1,3}$/.test(a)) return fail(line, "Each score needs a whole number for both teams.");
        if (n !== scores.length) return fail(line, "A set is blank before a set with a score.");
        scores.push({ home: Number(h), away: Number(a) });
      }
    } else if (cell && !/^[-–:]$/.test(cell)) {
      const parts = cell
        .split(/[,;/]/)
        .map((p) => p.trim())
        .filter(Boolean);
      const read = parts.map(pair);
      if (read.some((p) => !p)) return fail(line, `"${cell}" isn't a score. Write it like 25-20, 18-25 (home first).`);
      if (scoring === "score" && read.length > 1) return fail(line, "This sport has one score a game.");
      scores = read as SetScore[];
    }
    // Spreadsheets fill unplayed sets with 0-0
    if (scoring === "sets") while (scores.length && !scores.at(-1)!.home && !scores.at(-1)!.away) scores.pop();

    // Status
    const word = get("status").toLowerCase();
    const sideOf = (v: string): Side | null => {
      const s = v.toLowerCase();
      return s === "home" || s === home.toLowerCase() ? "home" : s === "away" || s === away.toLowerCase() ? "away" : null;
    };
    let status: GameStatus = scores.length ? "final" : "scheduled";
    let forfeitWinner: Side | null = null;
    const by = get("forfeitedBy");
    if (/forfeit/.test(word) || by) {
      status = "forfeit";
      const loser = sideOf(by) ?? (/^home\b/.test(word) ? "home" : /^away\b/.test(word) ? "away" : null);
      forfeitWinner = loser ? (loser === "home" ? "away" : "home") : sideOf(get("winner"));
      if (!forfeitWinner) return fail(line, 'Say who forfeited: a "Forfeited by" column with the team\'s name, or a Winner column.');
      scores = [];
    } else if (/^(cancel|cancell?ed)$/.test(word) || word === "postponed") {
      status = word === "postponed" ? "postponed" : "cancelled";
      if (scores.length) return fail(line, `A ${status} game can't have a score.`);
    } else if (!/^(|scheduled|upcoming|final|played|complete|completed)$/.test(word)) {
      return fail(line, `"${get("status")}" isn't a status. Use Final, Scheduled, Forfeit, Cancelled or Postponed.`);
    } else if (/^(final|played|complete|completed)$/.test(word) && !scores.length) {
      return fail(line, "A final game needs its score.");
    }

    const venue = get("venue");
    const court = get("court");
    if (venue.length > 100 || court.length > 60) return fail(line, "That venue or court name is too long.");
    out.games.push({ line, date, time, venue, court, home, away, division: get("division"), status, sets: scores, forfeitWinner });
  });

  if (out.needsYear) fail(1, "Some dates have no year. Say which year the season starts.");
  if (playoffs)
    out.warnings.push({
      line: firstPlayoff,
      message: `${playoffs} playoff game${playoffs === 1 ? " is" : "s are"} left out. Set up brackets in the season's Playoffs.`,
    });
  if (byes) out.warnings.push({ line: 1, message: `${byes} bye row${byes === 1 ? " is" : "s are"} left out.` });

  // A team can't be in two games at once; two games on one court are worth a look
  const busy = new Map<string, number>();
  const courts = new Map<string, number>();
  for (const g of out.games) {
    for (const t of [g.home, g.away]) {
      const key = `${g.date} ${g.time} ${t.toLowerCase()}`;
      if (busy.has(key)) fail(g.line, `${t} already plays at this time on line ${busy.get(key)}.`);
      else busy.set(key, g.line);
    }
    if (!g.court) continue;
    const key = `${g.date} ${g.time} ${g.venue} ${g.court}`.toLowerCase();
    if (courts.has(key)) out.warnings.push({ line: g.line, message: `Same court and time as line ${courts.get(key)}.` });
    else courts.set(key, g.line);
  }
  const span = out.games.map((g) => g.date).sort();
  if (span.length && Date.parse(span.at(-1)!) - Date.parse(span[0]) > 364 * 86_400_000)
    fail(1, `The dates run from ${span[0]} to ${span.at(-1)}, more than a year. Check the years.`);
  if (!out.games.length && !out.errors.length) fail(1, "There are no regular-season games in the file.");
  return out;
}

/** Two made-up weeks: the first played, the second not yet. */
export function exampleScheduleCsv(scoring: Scoring): string {
  const scores = scoring === "sets" ? "Score" : "Home score,Away score";
  const won = scoring === "sets" ? '"25-20, 18-25, 25-19"' : "3,1";
  const lost = scoring === "sets" ? '"21-25, 17-25, 25-23"' : "0,2";
  const none = scoring === "sets" ? "" : ",";
  return [
    `Date,Time,Venue,Court,Home,Away,Division,Status,${scores}`,
    `2027-01-05,7:00 PM,Northside Gym,Court 1,Net Gains,Spike Lee,,Final,${won}`,
    `2027-01-05,8:15 PM,Northside Gym,Court 1,Sand Crabs,Block Party,,Final,${lost}`,
    `2027-01-12,7:00 PM,Northside Gym,Court 1,Net Gains,Sand Crabs,,,${none}`,
    `2027-01-12,8:15 PM,Northside Gym,Court 1,Spike Lee,Block Party,,,${none}`,
    "",
  ].join("\n");
}

export const EXAMPLE_TEAMS_CSV = `Team,First name,Last name,Captain,Division
Net Gains,Maya,Okafor,yes,
Net Gains,Leo,Brandt,,
Spike Lee,Priya,Nair,yes,
Sand Crabs,Noor,Haddad,yes,
Block Party,Owen,Vance,yes,
`;
