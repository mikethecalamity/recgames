/** A CSV into a season that's already set up: matches the file's teams, nights, times and courts to the season's. Pure. */
import { venueLabel } from "../venue-label";
import { closeName, matchCourt, squash, type Question } from "../season-import";
import { parseScheduleCsv, type ImportedGame, type Issue } from "./schedule-import";
import { issuesOf, sortGames, type Game, type Place, type Setup } from "./season-build";
import type { Sport } from "./sports";

export const NONE = "none";

export interface LoadAnswers {
  dayFirst?: boolean;
  /** File team (lowercase) → a season team's id, or NONE */
  teams?: Record<string, string>;
  /** "file venue|file court" (lowercase) → a place key, or NONE */
  places?: Record<string, string>;
}

export interface LoadPlan {
  errors: Issue[];
  /** A date that could be month first or day first */
  needsOrder: string | null;
  /** What a file without a header row was read as */
  columns: string | null;
  teams: Question[];
  places: Question[];
  /** What the file has and the season doesn't */
  missing: { teams: string[]; dates: string[]; times: string[]; courts: string[] };
  /** Games that can't be placed because of what's missing */
  unplaced: number;
  playoffs: number;
  /** Games that come in without their score or status */
  scored: number;
  /** The games that can be placed, locked */
  games: Game[];
  ready: boolean;
}

const lower = (s: string) => s.toLowerCase();
const placeKey = (g: ImportedGame) => lower(`${g.venue}|${g.court}`);

/** The season's place a file's venue and court mean; sure = nothing to show the admin, several = more than one fits. */
function findPlace(places: Place[], venue: string, court: string): { key: string | null; sure: boolean; several?: boolean } {
  // One column with both, as our own export writes it
  const whole = lower([venue, court].filter(Boolean).join(" "));
  const same = whole ? places.filter((p) => p.venue?.some((name) => lower(venueLabel({ name }, p.court)) === whole)) : [];
  if (same.length === 1) return { key: same[0].key, sure: true };
  const named = venue ? places.filter((p) => p.venue?.some((n) => lower(n) === lower(venue))) : places;
  const near = named.length ? named : places.filter((p) => p.venue?.some((n) => closeName(n, venue)));
  const among = near.length ? near : places;
  const sureVenue = !venue || named.length > 0;
  if (!court) {
    const parks = among.filter((p) => !p.court);
    const list = parks.length ? parks : among;
    return list.length === 1 ? { key: list[0].key, sure: sureVenue && !!parks.length } : { key: null, sure: false };
  }
  const found = among.flatMap((p) => {
    const name = p.court ?? p.label;
    const m = matchCourt(court, { id: p.key, name: p.venue?.[0] ?? "", nickname: p.venue?.[1], courts: [{ id: p.key, name }] });
    return m.court ? [{ key: p.key, exact: m.exact }] : [];
  });
  const exact = found.filter((f) => f.exact);
  const best = exact.length ? exact : found;
  return best.length === 1 ? { key: best[0].key, sure: sureVenue && best[0].exact } : { key: null, sure: false, several: best.length > 1 };
}

export function loadCsv(setup: Setup, text: string, sport: Sport, answers: LoadAnswers = {}): LoadPlan {
  const year = setup.nights.length ? Number(setup.nights[0].date.slice(0, 4)) : undefined;
  const file = parseScheduleCsv(text, sport, { year, dayFirst: answers.dayFirst });
  const out: LoadPlan = {
    errors: [...file.errors],
    needsOrder: file.needsOrder,
    columns: file.columns && file.columns.map((c) => `${c.index + 1} = ${c.role}`).join(", "),
    teams: [],
    places: [],
    missing: { teams: [], dates: [], times: [], courts: [] },
    unplaced: 0,
    playoffs: file.playoffs.length,
    scored: 0,
    games: [],
    ready: false,
  };
  if (out.errors.length) return out;

  // ------------------------------------------------------------------------------------------------ teams
  const names = [...new Map(file.games.flatMap((g) => [g.home, g.away]).map((n) => [lower(n), n])).values()];
  const guesses = names.map((name) => {
    const exact = setup.teams.filter((t) => lower(t.name) === lower(name));
    const same = exact.length ? exact : setup.teams.filter((t) => squash(t.name) === squash(name));
    const near = same.length ? same : setup.teams.filter((t) => closeName(t.name, name));
    return { name, sure: same.length === 1 ? same[0].id : null, guess: near.length === 1 ? near[0].id : near.length ? null : NONE };
  });
  const sure = new Set(guesses.map((g) => g.sure));
  const team = new Map<string, string | null>();
  for (const { name, sure: id, guess } of guesses) {
    const answer = answers.teams?.[lower(name)];
    const valid = answer === NONE || setup.teams.some((t) => t.id === answer);
    // A guess never doubles up on a team another name has
    const taken = !!guess && guess !== NONE && (sure.has(guess) || guesses.filter((g) => !g.sure && g.guess === guess).length > 1);
    const choice = valid ? answer! : (id ?? (taken ? null : guess));
    team.set(lower(name), choice);
    if (id && !valid) continue;
    out.teams.push({
      key: lower(name),
      label: name,
      choice,
      options: [...setup.teams.map((t) => ({ value: t.id, label: t.name })), { value: NONE, label: "Not in this season" }],
    });
    if (choice === NONE) out.missing.teams.push(name);
  }
  const used = [...team.values()].filter((v) => v && v !== NONE);
  for (const t of setup.teams) {
    if (used.indexOf(t.id) !== used.lastIndexOf(t.id))
      out.errors.push({ line: 1, message: `${t.name} is chosen for two teams in the file.` });
  }

  // ------------------------------------------------------------------------------------------------ courts
  const places = [...new Map(setup.nights.flatMap((n) => n.places).map((p) => [p.key, p])).values()];
  const place = new Map<string, string | null>();
  for (const g of file.games) {
    const k = placeKey(g);
    if (place.has(k)) continue;
    const found = findPlace(places, g.venue, g.court);
    const answer = answers.places?.[k];
    const valid = answer === NONE || places.some((p) => p.key === answer);
    const choice = valid ? answer! : (found.key ?? (places.length === 1 || (g.court && !found.several) ? NONE : null));
    place.set(k, choice);
    if (found.sure && !valid) continue;
    const label = [g.venue, g.court].filter(Boolean).join(" ") || "No venue in the file";
    out.places.push({
      key: k,
      label,
      choice,
      options: [...places.map((p) => ({ value: p.key, label: p.label })), { value: NONE, label: "Not in this season" }],
    });
    if (choice === NONE) out.missing.courts.push(label);
  }

  // ------------------------------------------------------------------------------------------------ games
  const missing = { dates: new Set<string>(), times: new Set<string>(), courts: new Set(out.missing.courts) };
  const lines: number[] = [];
  for (const g of file.games) {
    if (g.sets.length || g.status !== "scheduled") out.scored++;
    const night = setup.nights.find((n) => n.date === g.date);
    const slot = night?.slots.find((s) => s.time === g.time);
    const key = place.get(placeKey(g));
    const at = night?.places.find((p) => p.key === key);
    const home = team.get(lower(g.home));
    const away = team.get(lower(g.away));
    if (!night) missing.dates.add(g.date);
    else if (!slot) missing.times.add(`${g.time} on ${g.date}`);
    if (night && key && key !== NONE && !at) missing.courts.add(`${places.find((p) => p.key === key)!.label} on ${g.date}`);
    if (!night || !slot || !at || !home || !away || home === NONE || away === NONE) {
      // Waiting on an answer isn't the same as missing
      if (key !== null && home !== null && away !== null) out.unplaced++;
      continue;
    }
    lines.push(g.line);
    out.games.push({
      night: night.dayId,
      slot: slot.id,
      place: at.key,
      home,
      away,
      locked: true,
      ...(g.exhibition && { exhibition: true }),
    });
  }
  out.missing.dates = [...missing.dates];
  out.missing.times = [...missing.times];
  out.missing.courts = [...missing.courts];
  for (const issue of issuesOf(setup, out.games)) {
    if (issue.level === "error") out.errors.push({ line: lines[Number(issue.matchIds[0])], message: issue.text });
  }
  out.ready = !out.errors.length && [...out.teams, ...out.places].every((q) => q.choice);
  out.games = sortGames(setup, out.games);
  return out;
}
