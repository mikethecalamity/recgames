/**
 * Works out a whole season from the parsed schedule (and teams) files: dates, nights, times, places, format and the
 * questions only the admin can answer. Used for both the preview and the save, so they can't disagree. Pure.
 */
import { addDays, weekday } from "./games/dates";
import { MAX_TEAM_NAME, parseScheduleCsv, type ColumnGuess, type ImportedGame, type Issue } from "./games/schedule-import";
import { seasonNights, type SeasonNight } from "./games/season-nights";
import { summarizeSets, validFormat, type MatchFormat } from "./games/sets";
import type { Sport } from "./games/sports";
import type { Tiebreaker } from "./games/standings";
import { parseTeamCsv } from "./games/team-import";
import { editDistance } from "./name-match";
import { linkPlayer, type Candidate, type KnownPlayer } from "./player-match";
import { planPlayoffs, type PlayoffPlan } from "./season-import-playoffs";

export const MAX_TEAMS = 100;
export const MAX_PLAYERS = 1500;
const MAX_PLAYER_NAME = 80;
const MAX_VENUES = 20;
const MAX_COURTS = 60;

export interface KnownVenue {
  id: string;
  name: string;
  nickname?: string | null;
  courts: { id: string; name: string }[];
}

export interface Answers {
  /** Teams file line → a player's id or "new" */
  players?: Record<number, string>;
  /** Schedule team name (lowercase) → a teams-file team's name, or "new" */
  teams?: Record<string, string>;
  /** File venue (lowercase, "" = courts with no venue) → venue id or "new" */
  venues?: Record<string, string>;
  /** Court question key → court id or "new" */
  courts?: Record<string, string>;
  /** Name for the new venue when the file names none */
  venueName?: string;
  /** Street address for a new venue, by file venue (lowercase) */
  addresses?: Record<string, string>;
  format?: { kind: "fixed" | "best_of"; sets: number };
  year?: number;
  dayFirst?: boolean;
  /** Headerless schedule: column index → what it holds */
  columns?: Record<number, string>;
  /** "name:<bracket in the file>" and "fit:<bracket key>" answers */
  brackets?: Record<string, string>;
}

export interface Question {
  key: string;
  /** As the file writes it */
  label: string;
  options: { value: string; label: string }[];
  /** null = still to answer */
  choice: string | null;
}

export interface ImportPlayer {
  line: number;
  first_name: string;
  last_name: string;
  captain: boolean;
  candidates: Candidate[];
  choice: string | null;
}

export interface ImportTeam {
  name: string;
  division: string | null;
  players: ImportPlayer[];
}

export interface Plan {
  errors: (Issue & { file: "schedule" | "teams" })[];
  warnings: (Issue & { file: "schedule" | "teams" })[];
  needsYear: boolean;
  needsOrder: string | null;
  columns: ColumnGuess[] | null;
  playoffs: PlayoffPlan;
  /** Games with no result whose date has passed */
  unscored: number;
  /** The season has ended, so it goes straight to Past seasons */
  ended: boolean;
  teams: ImportTeam[];
  teamQuestions: Question[];
  venueQuestions: Question[];
  courtQuestions: Question[];
  /** The file has courts or games but names no venue for them, and the answer is a new one */
  needsVenueName: boolean;
  /** Venues and courts this import would add, for the organization-admin check and the review */
  newPlaces: string[];
  format: MatchFormat;
  games: (ImportedGame & { courtKey: string | null })[];
  suggestedName: string;
  startsOn: string;
  endsOn: string;
  weekdays: number[];
  weeks: number;
  nights: SeasonNight[];
  slots: { weekday: number | null; times: string[] }[];
  places: { weekday: number | null; venues: string[]; courts: string[] }[];
  venues: { key: string; id: string | null; name: string; address: string }[];
  courts: { key: string; venue: string; id: string | null; name: string }[];
  /** Everything is answered and nothing is wrong */
  ready: boolean;
}

const squash = (s: string) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/^the /, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Close but not the same: a typo, a missing "The" or a captain's name in brackets. "Team 1" is not "Team 2". */
export function closeName(a: string, b: string): boolean {
  const x = squash(a);
  const y = squash(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.replace(/\D/g, "") !== y.replace(/\D/g, "")) return false;
  const len = Math.min(x.length, y.length);
  return len > 3 && editDistance(x, y) <= (len <= 7 ? 1 : 2);
}

/** "court  1", "Court 1" and "1" are one court; "Field 1" is another */
const courtKeyOf = (name: string) => {
  const key = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return /^\d+$/.test(key) ? `court${key}` : key || name.toLowerCase();
};

const sorted = <T extends string | number>(set: Iterable<T>) => [...new Set(set)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

function seasonName(start: string): string {
  const [y, m] = start.split("-").map(Number);
  const season = m >= 3 && m <= 5 ? "Spring" : m >= 6 && m <= 8 ? "Summer" : m >= 9 && m <= 11 ? "Fall" : "Winter";
  return `${season} ${y}`;
}

/** The match format the scores fit: the league's if it does, else what the file shows. */
export function inferFormat(games: ImportedGame[], sport: Sport, league: MatchFormat): MatchFormat {
  if (sport.scoring === "score") return { kind: "fixed", sets: 1, ties: sport.ties };
  const played = games.filter((g) => g.sets.length);
  const fits = (f: MatchFormat) => validFormat(f) && played.every((g) => summarizeSets(g.sets, f).complete);
  if (fits(league)) return league;
  const longest = Math.max(...played.map((g) => g.sets.length));
  const fixed: MatchFormat = { kind: "fixed", sets: longest };
  if (fits(fixed)) return fixed;
  const need = Math.max(
    ...played.map((g) => Math.max(g.sets.filter((s) => s.home > s.away).length, g.sets.filter((s) => s.away > s.home).length)),
  );
  const bestOf: MatchFormat = { kind: "best_of", sets: need * 2 - 1 };
  return fits(bestOf) ? bestOf : league;
}

export function planImport(input: {
  scheduleCsv: string;
  teamsCsv: string;
  answers: Answers;
  sport: Sport;
  leagueFormat: MatchFormat;
  venues: KnownVenue[];
  players: KnownPlayer[];
  /** The league's playoffs JSON and tiebreakers, for the playoff rows */
  playoffs?: unknown;
  tiebreakers?: Tiebreaker[];
  /** Today in the league's time zone */
  today?: string;
  /** Organization admins may add venues */
  canAddPlaces?: boolean;
}): Plan {
  const { answers, sport, venues: known, today } = input;
  const schedule = parseScheduleCsv(input.scheduleCsv, sport, {
    year: answers.year,
    dayFirst: answers.dayFirst,
    columns: answers.columns,
    today,
  });
  const hasTeams = input.teamsCsv.trim() !== "";
  let roster = hasTeams ? parseTeamCsv(input.teamsCsv) : { teams: [], errors: [], warnings: [] };
  // Sizes come first: nothing below compares names until they're all small and few
  const people = roster.teams.flatMap((t) => t.players);
  const tooBig =
    roster.teams.length > MAX_TEAMS
      ? { line: 1, message: `That's more than ${MAX_TEAMS} teams.` }
      : people.length > MAX_PLAYERS
        ? { line: 1, message: `That's more than ${MAX_PLAYERS} players.` }
        : roster.teams.some((t) => t.name.length > MAX_TEAM_NAME || (t.division?.length ?? 0) > MAX_TEAM_NAME)
          ? { line: 1, message: "A team or division name is too long." }
          : people.some((p) => p.firstName.length > MAX_PLAYER_NAME || p.lastName.length > MAX_PLAYER_NAME)
            ? {
                line: people.find((p) => p.firstName.length > MAX_PLAYER_NAME || p.lastName.length > MAX_PLAYER_NAME)!.line,
                message: "That name is too long.",
              }
            : null;
  if (tooBig) roster = { teams: [], errors: [tooBig], warnings: [] };
  const errors: Plan["errors"] = [
    ...schedule.errors.map((e) => ({ ...e, file: "schedule" as const })),
    ...roster.errors.map((e) => ({ ...e, file: "teams" as const })),
  ];
  const warnings: Plan["warnings"] = [
    ...schedule.warnings.map((e) => ({ ...e, file: "schedule" as const })),
    ...roster.warnings.map((e) => ({ ...e, file: "teams" as const })),
  ];
  const every = [...schedule.games, ...schedule.playoffs];
  const distinct = (values: string[]) => new Set(values.map((v) => v.toLowerCase())).size;
  const crowded =
    distinct(every.flatMap((g) => [g.home, g.away])) > MAX_TEAMS
      ? `That's more than ${MAX_TEAMS} teams.`
      : distinct(every.map((g) => g.venue)) > MAX_VENUES
        ? `That's more than ${MAX_VENUES} venues.`
        : distinct(every.map((g) => `${g.venue}|${g.court}`)) > MAX_COURTS
          ? `That's more than ${MAX_COURTS} courts.`
          : null;
  if (crowded) errors.push({ file: "schedule", line: 1, message: crowded });
  const games = crowded ? [] : schedule.games;
  const playoffGames = crowded ? [] : schedule.playoffs;
  const allGames = [...games, ...playoffGames];

  // ------------------------------------------------------------------------------------------------ teams
  const teams: ImportTeam[] = roster.teams.map((t) => ({
    name: t.name,
    division: t.division,
    players: t.players.map((p) => {
      const { sure, candidates } = linkPlayer(p, input.players);
      const answer = answers.players?.[p.line];
      const answered = answer === "new" || candidates.some((c) => c.player_id === answer) ? answer! : null;
      return {
        line: p.line,
        first_name: p.firstName,
        last_name: p.lastName,
        captain: p.captain,
        candidates,
        choice: answered ?? sure ?? (candidates.length ? null : "new"),
      };
    }),
  }));
  const fileTeams = new Map(teams.map((t) => [t.name.toLowerCase(), t]));

  const inSchedule = new Map<string, { name: string; divisions: Map<string, string>; line: number; games: number }>();
  const together = new Set<string>(); // two names in one slot (or one game) are two teams
  const slot = new Map<string, string[]>();
  for (const g of allGames) {
    const at = `${g.date} ${g.time}`;
    for (const name of [g.home, g.away]) {
      const key = name.toLowerCase();
      const seen = inSchedule.get(key) ?? { name, divisions: new Map<string, string>(), line: g.line, games: 0 };
      seen.games++;
      if (g.division && !g.bracket && !seen.divisions.has(g.division.toLowerCase()))
        seen.divisions.set(g.division.toLowerCase(), g.division);
      inSchedule.set(key, seen);
      for (const other of slot.get(at) ?? []) together.add([key, other].sort().join("\n"));
      slot.set(at, [...(slot.get(at) ?? []), key]);
    }
  }

  const teamQuestions: Question[] = [];
  const rename = new Map<string, string>(); // schedule name (lowercase) → the season's team name
  const open = new Set<string>(); // waiting on an answer
  // Names with more games first, so a typo is asked about, not the name it's a typo of
  const order = [...inSchedule].sort((a, b) => b[1].games - a[1].games || a[1].line - b[1].line);
  const settled: [string, string][] = []; // schedule names that are a team of their own
  for (const [key, t] of order) {
    const exact = fileTeams.get(key);
    if (exact) {
      rename.set(key, exact.name);
      continue;
    }
    const near = [
      ...[...fileTeams].filter(([k, f]) => !inSchedule.has(k) && closeName(t.name, f.name)).map(([k, f]) => [k, f.name]),
      ...[...settled, ...order.filter(([k]) => fileTeams.has(k)).map(([k]) => [k, fileTeams.get(k)!.name])].filter(
        ([k, name]) => !together.has([key, k].sort().join("\n")) && closeName(t.name, name),
      ),
    ].map(([, name]) => name);
    const answer = answers.teams?.[key];
    const choice = answer === "new" || near.includes(answer ?? "") ? answer! : null;
    if (near.length) {
      teamQuestions.push({
        key,
        label: t.name,
        choice,
        options: [...near.map((n) => ({ value: n, label: n })), { value: "new", label: "A different team" }],
      });
      if (choice && choice !== "new") {
        rename.set(key, choice);
        continue;
      }
      if (!choice) {
        open.add(key);
        continue;
      }
    } else if (hasTeams) {
      warnings.push({ file: "schedule", line: t.line, message: `${t.name} isn't in the teams file, so it's added with no players.` });
    }
    rename.set(key, t.name);
    settled.push([key, t.name]);
    teams.push({ name: t.name, division: null, players: [] });
  }
  // One division a team, whatever the capitals
  const byName = new Map(teams.map((t) => [t.name.toLowerCase(), t]));
  const spelling = new Map<string, string>();
  for (const t of teams) {
    if (!t.division) continue;
    const low = t.division.toLowerCase();
    if (!spelling.has(low)) spelling.set(low, t.division);
    t.division = spelling.get(low)!;
  }
  for (const [key, t] of inSchedule) {
    const team = byName.get(rename.get(key)?.toLowerCase() ?? "");
    if (!team) continue;
    for (const [low, division] of t.divisions) {
      if (!spelling.has(low)) spelling.set(low, division);
      if (!team.division) team.division = spelling.get(low)!;
      else if (team.division.toLowerCase() !== low)
        errors.push({ file: "schedule", line: t.line, message: `${team.name} is in two divisions (${team.division} and ${division}).` });
    }
  }
  // Two schedule names answered as one team would have it playing itself, or twice at once
  const atOnce = new Set<string>();
  for (const g of games) {
    for (const name of [g.home, g.away]) {
      const to = rename.get(name.toLowerCase());
      if (!to) continue;
      const key = `${g.date} ${g.time} ${to}`;
      if (atOnce.has(key)) errors.push({ file: "schedule", line: g.line, message: `${to} is in two games at once.` });
      atOnce.add(key);
    }
  }
  const linked = new Map<string, string>();
  for (const t of teams) {
    for (const p of t.players) {
      const pick = p.candidates.find((c) => c.player_id === p.choice);
      if (!pick) continue;
      const first = linked.get(pick.player_id);
      if (first && first !== t.name)
        errors.push({ file: "teams", line: p.line, message: `${pick.name} is on both ${first} and ${t.name}.` });
      linked.set(pick.player_id, t.name);
    }
  }

  // ------------------------------------------------------------------------------------------------ venues and courts
  const fileVenues = new Map<string, string>(); // lowercase → as written
  for (const g of allGames) if (g.venue || g.court) fileVenues.set(g.venue.toLowerCase(), g.venue);
  const venueQuestions: Question[] = [];
  const venues: Plan["venues"] = [];
  const venueKey = new Map<string, string>(); // file venue → plan venue key
  let needsVenueName = false;
  for (const [key, label] of fileVenues) {
    const exact = key ? known.find((v) => v.name.toLowerCase() === key || v.nickname?.toLowerCase() === key) : undefined;
    const close = key && !exact ? known.filter((v) => closeName(v.name, label)) : [];
    const answer = answers.venues?.[key];
    const valid = answer === "new" || known.some((v) => v.id === answer);
    const choice = valid ? answer! : (exact?.id ?? (close.length || (!key && known.length) ? null : "new"));
    const ordered = [...close, ...known.filter((v) => !close.includes(v))];
    venueQuestions.push({
      key,
      label: label || "Which venue are the courts at?",
      choice,
      options: [
        ...ordered.map((v) => ({ value: v.id, label: v.name })),
        ...(input.canAddPlaces === false && known.length ? [] : [{ value: "new", label: "New venue" }]),
      ],
    });
    if (!choice) continue;
    const existing = known.find((v) => v.id === choice);
    const name = existing?.name ?? (label || (answers.venueName ?? "").trim());
    if (!existing && !label) needsVenueName = true;
    if (!name) continue;
    if (name.length > 100) errors.push({ file: "schedule", line: 1, message: "That venue name is too long." });
    const planKey = existing?.id ?? `new:${name.toLowerCase()}`;
    venueKey.set(key, planKey);
    if (!venues.some((v) => v.key === planKey))
      venues.push({
        key: planKey,
        id: existing?.id ?? null,
        name,
        address: existing ? "" : (answers.addresses?.[key] ?? "").trim().slice(0, 200),
      });
  }

  const courtQuestions: Question[] = [];
  const courts: Plan["courts"] = [];
  const courtOf = new Map<string, string>(); // "file venue|file court" → plan court key
  for (const g of allGames) {
    if (!g.court) continue;
    const fileKey = `${g.venue.toLowerCase()}|${g.court.toLowerCase()}`;
    const vk = venueKey.get(g.venue.toLowerCase());
    if (!vk || courtOf.has(fileKey) || courtQuestions.some((q) => q.key === fileKey)) continue;
    const venue = known.find((v) => v.id === vk);
    const exact = venue?.courts.find((c) => courtKeyOf(c.name) === courtKeyOf(g.court));
    let choice: string | null = exact?.id ?? "new";
    if (venue?.courts.length) {
      const answer = answers.courts?.[fileKey];
      const valid = answer === "new" || venue.courts.some((c) => c.id === answer);
      choice = valid ? answer! : (exact?.id ?? null);
      if (!exact)
        courtQuestions.push({
          key: fileKey,
          label: `${g.court} at ${venue.name}`,
          choice,
          options: [...venue.courts.map((c) => ({ value: c.id, label: c.name })), { value: "new", label: "New court" }],
        });
    }
    if (!choice) continue;
    const court = venue?.courts.find((c) => c.id === choice);
    const planKey = court?.id ?? `new:${vk}|${courtKeyOf(g.court)}`;
    courtOf.set(fileKey, planKey);
    if (!courts.some((c) => c.key === planKey))
      courts.push({ key: planKey, venue: vk, id: court?.id ?? null, name: court?.name ?? g.court });
  }
  const newPlaces = [
    ...venues.filter((v) => !v.id).map((v) => v.name),
    ...courts.filter((c) => !c.id).map((c) => `${c.name} at ${venues.find((v) => v.key === c.venue)!.name}`),
  ];
  const courtless = sorted(allGames.filter((g) => g.venue && !g.court).map((g) => g.venue));
  if (courtless.length > 1)
    warnings.push({ file: "schedule", line: 1, message: "Games at a venue with no courts don't record which venue they're at." });

  // Two games on one saved court at once
  const taken = new Map<string, number>();
  for (const g of allGames) {
    const court = courtOf.get(`${g.venue.toLowerCase()}|${g.court.toLowerCase()}`);
    if (!court) continue;
    const key = `${g.date} ${g.time} ${court}`;
    if (taken.has(key) && !g.bracket)
      warnings.push({ file: "schedule", line: g.line, message: `Same court and time as line ${taken.get(key)}.` });
    else taken.set(key, g.line);
  }

  // ------------------------------------------------------------------------------------------------ format and results
  const inferred = inferFormat(games, sport, input.leagueFormat);
  const asked = answers.format;
  const format: MatchFormat = sport.scoring === "sets" && asked && validFormat(asked) ? { kind: asked.kind, sets: asked.sets } : inferred;
  for (const g of games) {
    if (!g.sets.length) continue;
    const s = summarizeSets(g.sets, format);
    const message =
      s.errors[0] ??
      (s.complete
        ? null
        : `${g.sets.length} set${g.sets.length === 1 ? "" : "s"} doesn't finish a ${format.kind === "fixed" ? `${format.sets}-set match` : `best of ${format.sets}`}.`);
    if (message) errors.push({ file: "schedule", line: g.line, message });
  }

  // ------------------------------------------------------------------------------------------------ dates and times
  const dates = sorted(games.map((g) => g.date));
  const everyDate = sorted(allGames.map((g) => g.date));
  const startsOn = everyDate[0] ?? "";
  const endsOn = everyDate.at(-1) ?? "";
  const weekdays = sorted(dates.map(weekday));
  const weeks = new Set(dates.map((d) => addDays(d, -weekday(d)))).size;
  let nights: SeasonNight[] = [];
  if (dates.length) {
    const played = new Set(dates);
    const skipped: string[] = [];
    // To the Saturday of the last week, as the Dates page counts it: a game day after the last game is a skipped one
    const last = addDays(dates.at(-1)!, 6 - weekday(dates.at(-1)!));
    for (let d = dates[0]; d <= last; d = addDays(d, 1)) if (weekdays.includes(weekday(d)) && !played.has(d)) skipped.push(d);
    try {
      nights = seasonNights(dates[0], weeks, weekdays, skipped);
    } catch (e) {
      errors.push({ file: "schedule", line: 1, message: (e as Error).message });
    }
  }

  // The season's lists hold everything; a day of the week that uses less gets its own
  const allTimes = sorted(games.map((g) => g.time));
  const slots: Plan["slots"] = games.length ? [{ weekday: null, times: allTimes }] : [];
  const courted = allGames.map((g) => ({
    playoff: !!g.bracket,
    day: weekday(g.date),
    venue: venueKey.get(g.venue.toLowerCase()) ?? null,
    court: courtOf.get(`${g.venue.toLowerCase()}|${g.court.toLowerCase()}`) ?? null,
  }));
  const placesOn = (list: typeof courted) => ({
    venues: sorted(list.flatMap((g) => (g.venue ? [g.venue] : []))),
    courts: sorted(list.flatMap((g) => (g.court ? [g.court] : []))),
  });
  const all = placesOn(courted);
  const places: Plan["places"] = all.venues.length ? [{ weekday: null, ...all }] : [];
  for (const day of weekdays) {
    const times = sorted(games.filter((g) => weekday(g.date) === day).map((g) => g.time));
    if (times.join() !== allTimes.join()) slots.push({ weekday: day, times });
    const own = placesOn(courted.filter((g) => g.day === day && !g.playoff));
    if (own.venues.length && JSON.stringify(own) !== JSON.stringify(all)) places.push({ weekday: day, ...own });
  }

  const withCourt = (g: ImportedGame) => ({
    ...g,
    home: rename.get(g.home.toLowerCase()) ?? g.home,
    away: rename.get(g.away.toLowerCase()) ?? g.away,
    courtKey: courtOf.get(`${g.venue.toLowerCase()}|${g.court.toLowerCase()}`) ?? null,
  });
  const season = games.map(withCourt);
  // Standings and brackets need every name settled first
  const playoffs = planPlayoffs(
    {
      rows: open.size || errors.length ? [] : playoffGames.map(withCourt),
      config: input.playoffs,
      regular: season,
      teams,
      format,
      sport,
      tiebreakers: input.tiebreakers ?? sport.tiebreakers,
      answers: answers.brackets ?? {},
      courtKeys: courts.map((c) => c.key),
    },
    closeName,
  );
  warnings.push(...playoffs.warnings.map((e) => ({ ...e, file: "schedule" as const })));
  const unscored = today ? allGames.filter((g) => g.date < today && g.status === "scheduled").length : 0;

  const questions = [...teamQuestions, ...venueQuestions, ...courtQuestions];
  return {
    errors,
    warnings,
    needsYear: schedule.needsYear,
    needsOrder: schedule.needsOrder,
    columns: schedule.columns,
    playoffs,
    unscored,
    ended: !!today && !!endsOn && endsOn < today,
    teams,
    teamQuestions,
    venueQuestions,
    courtQuestions,
    needsVenueName,
    newPlaces,
    format,
    games: season,
    suggestedName: startsOn ? seasonName(startsOn) : "",
    startsOn,
    endsOn,
    weekdays,
    weeks,
    nights,
    slots,
    places,
    venues,
    courts,
    ready:
      !errors.length &&
      games.length > 0 &&
      playoffs.ready &&
      questions.every((q) => q.choice) &&
      teams.every((t) => t.players.every((p) => p.choice)) &&
      (!needsVenueName || !!answers.venueName?.trim()),
  };
}

/** What import_season takes. Only call it on a ready plan. */
export function importPayload(plan: Plan, name: string, slug: string) {
  return {
    name,
    slug,
    starts_on: plan.startsOn,
    ends_on: plan.endsOn,
    weekdays: plan.weekdays,
    weeks: plan.weeks,
    format: plan.format.kind,
    sets: plan.format.sets,
    nights: plan.nights,
    slots: plan.slots,
    venues: plan.venues,
    courts: plan.courts,
    places: plan.places,
    teams: plan.teams.map((t) => ({
      name: t.name,
      division: t.division,
      players: t.players.map((p) => ({
        player_id: p.choice === "new" ? null : p.choice,
        first_name: p.first_name,
        last_name: p.last_name,
        captain: p.captain,
      })),
    })),
    games: plan.games.map((g) => ({
      date: g.date,
      time: g.time,
      court: g.courtKey,
      home: g.home,
      away: g.away,
      status: g.status,
      sets: g.sets,
      forfeit_winner: g.forfeitWinner,
    })),
    playoffs: plan.playoffs.save,
  };
}
