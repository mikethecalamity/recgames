/**
 * Playoff setup as data. The config (saved as JSON on the league and the season) says what brackets there
 * are, who fills each seed, the format of each round and when to play. Pure: no database, no React.
 *
 * parsePlayoffs() checks the untrusted JSON, toBracketDefs() turns it into brackets.ts definitions,
 * fillSeeds() puts real teams in once the season is over, placePlayoffGames() gives each game a time.
 */
import { buildBrackets, roundKeyOf, roundName, type BracketDef, type BracketMatch, type Entrant, type Source } from "./brackets";
import { validFormat, type MatchFormat } from "./sets";

export type SeedPick =
  /** `division`: its position in the season's list, from 0; the seed is then the place in that division */
  | { kind: "seed"; seed: number; division?: number }
  | { kind: "team"; team: string }
  | { kind: "championOf"; bracket: string }
  | { kind: "runnerUpOf"; bracket: string };

export interface PlayoffBracket {
  key: string;
  name: string;
  kind: "single" | "double";
  size: number;
  thirdPlace: boolean;
  reset: boolean;
  seeds: SeedPick[];
  format: { all: MatchFormat } | { byRound: Record<string, MatchFormat> };
  /** `startTimes`: each date's own, in the dates' order; without them every date starts at `startTime` */
  schedule: { dates: string[]; startTime: string; startTimes?: string[]; minutesPerSet: number };
}

export type PlayoffConfig = PlayoffBracket[];

/** One playoff for all the divisions: its seeds name one. Otherwise each division plays the whole setup on its own. */
export const isCombined = (config: Pick<PlayoffBracket, "seeds">[]) =>
  config.some((b) => b.seeds.some((s) => s.kind === "seed" && s.division !== undefined));

/** The n-th seed (from 1) of `divisions` divisions taken in turn: 1st North, 1st South, 2nd North… */
export const seedInTurn = (n: number, divisions: number): SeedPick => ({
  kind: "seed",
  seed: Math.floor((n - 1) / divisions) + 1,
  division: (n - 1) % divisions,
});
/** Its number again. A seed that names no division is its own. */
export const turnOf = (s: { seed: number; division?: number }, divisions: number) =>
  s.division === undefined ? s.seed : (s.seed - 1) * divisions + s.division + 1;

const mapSeeds = <T extends Pick<PlayoffBracket, "seeds">>(config: T[], to: (s: Extract<SeedPick, { kind: "seed" }>) => SeedPick): T[] =>
  config.map((b) => ({ ...b, seeds: b.seeds.map((s) => (s.kind === "seed" ? to(s) : s)) }));
/** One overall list of seeds → the divisions in turn, so the first round is played across divisions. */
export const combine = <T extends Pick<PlayoffBracket, "seeds">>(config: T[], divisions: number) =>
  mapSeeds(config, (s) => (s.division === undefined ? seedInTurn(s.seed, divisions) : s));
/** And back. `divisions`: how many there are, if known (else as many as the seeds name). */
export function separate<T extends Pick<PlayoffBracket, "seeds">>(config: T[], divisions = 2): T[] {
  const named = config.flatMap((b) => b.seeds.flatMap((s) => (s.kind === "seed" && s.division !== undefined ? [s.division + 1] : [])));
  return mapSeeds(config, (s) => ({ kind: "seed", seed: turnOf(s, Math.max(divisions, ...named)) }));
}

/** A setup's brackets as a season with these divisions plays them: one set for all, or one for each ("North · Finals"). */
export function divisionPlayoffs(config: PlayoffConfig, divisions: { name: string }[] | null): PlayoffConfig {
  if (!divisions) return isCombined(config) ? separate(config) : config;
  if (isCombined(config)) return config;
  const picked = config.find((b) => b.seeds.some((s) => s.kind === "team"));
  if (picked)
    fail(`"${picked.name}" has a team picked by name. Each division plays this setup, so pick seeds, or turn on Combined playoffs.`);
  return divisions.flatMap((d, i) =>
    config.map((b) => ({
      ...b,
      key: `${b.key}-d${i + 1}`,
      name: `${d.name} · ${b.name}`,
      seeds: b.seeds.map(
        (s): SeedPick => (s.kind === "seed" ? { ...s, division: i } : s.kind === "team" ? s : { ...s, bracket: `${s.bracket}-d${i + 1}` }),
      ),
    })),
  );
}

/** The brackets a season plays: its setup, for its divisions, cut down to its teams once they're all in (and in a division). */
export function seasonBrackets(config: PlayoffConfig, teamCount: number, divisions: { name: string; teams: number }[] | null) {
  const all = divisionPlayoffs(config, divisions);
  const placed = divisions?.reduce((n, d) => n + d.teams, 0) ?? teamCount;
  if (!teamCount || placed < teamCount) return { config: all, skipped: [] };
  return fitPlayoffs(
    all,
    teamCount,
    divisions?.map((d) => d.teams),
  );
}

/** A season's brackets for a new season: no dates, and a seed in place of each team picked by hand. */
export function freshPlayoffs(config: PlayoffConfig): PlayoffConfig {
  const shared = isCombined(config);
  const divisions = Math.max(2, ...config.flatMap((b) => b.seeds.flatMap((s) => (s.kind === "seed" ? [(s.division ?? 0) + 1] : []))));
  const used = new Set(config.flatMap((b) => b.seeds.flatMap((s) => (s.kind === "seed" ? [turnOf(s, divisions)] : []))));
  const nextSeed = (): SeedPick => {
    let n = 1;
    while (used.has(n)) n++;
    used.add(n);
    return shared ? seedInTurn(n, divisions) : { kind: "seed", seed: n };
  };
  return config.map((b) => ({
    ...b,
    seeds: b.seeds.map((s) => (s.kind === "team" ? nextSeed() : s)),
    schedule: { dates: [], startTime: b.schedule.startTime, minutesPerSet: b.schedule.minutesPerSet },
  }));
}

const fail = (msg: string): never => {
  throw new Error(msg);
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isDate = (s: unknown) =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
export const isTime = (s: unknown) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

function parseFormat(v: unknown, where: string): MatchFormat {
  if (!isObj(v) || (v.kind !== "fixed" && v.kind !== "best_of") || typeof v.sets !== "number")
    fail(`${where}: the match format isn't valid.`);
  const o = v as Record<string, unknown>;
  const f: MatchFormat = { kind: o.kind as MatchFormat["kind"], sets: o.sets as number };
  if (o.ties === true) f.ties = true;
  if (!validFormat(f)) fail(`${where}: use 1 to 9 sets (an odd number for best of).`);
  return f;
}

function parseSeed(v: unknown, where: string): SeedPick {
  if (!isObj(v)) return fail(`${where}: a seed needs a choice.`);
  if (v.kind === "seed" && Number.isInteger(v.seed) && (v.seed as number) >= 1 && (v.seed as number) <= 256) {
    if (v.division === undefined) return { kind: "seed", seed: v.seed as number };
    if (Number.isInteger(v.division) && (v.division as number) >= 0 && (v.division as number) < 20)
      return { kind: "seed", seed: v.seed as number, division: v.division as number };
  }
  if (v.kind === "team" && typeof v.team === "string" && v.team && v.team.length <= 64) return { kind: "team", team: v.team };
  if ((v.kind === "championOf" || v.kind === "runnerUpOf") && typeof v.bracket === "string") return { kind: v.kind, bracket: v.bracket };
  return fail(`${where}: that seed choice isn't valid.`);
}

/** Checks untrusted JSON and returns it as a PlayoffConfig, or throws an error a person can read. */
export function parsePlayoffs(json: unknown): PlayoffConfig {
  if (!Array.isArray(json)) return fail("Playoffs must be a list of brackets.");
  if (json.length > 12) fail("At most 12 brackets.");
  const out: PlayoffConfig = json.map((raw, i) => {
    if (!isObj(raw)) return fail(`Bracket ${i + 1} isn't valid.`);
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name || name.length > 60) fail(`Bracket ${i + 1} needs a name of up to 60 characters.`);
    const at = `"${name}"`;
    if (typeof raw.key !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(raw.key) || raw.key.length > 40)
      fail(`${at}: the key must be lowercase letters, numbers and dashes.`);
    if (raw.kind !== "single" && raw.kind !== "double") fail(`${at}: pick single or double elimination.`);
    const kind = raw.kind as "single" | "double";
    if (!Number.isInteger(raw.size) || (raw.size as number) < 2 || (raw.size as number) > 32) fail(`${at}: 2 to 32 teams.`);
    const size = raw.size as number;
    if (!Array.isArray(raw.seeds) || raw.seeds.length !== size) fail(`${at}: needs one seed for each of the ${size} teams.`);
    const seeds = (raw.seeds as unknown[]).map((s, n) => parseSeed(s, `${at} seed ${n + 1}`));
    const ids = seeds.map((s) =>
      s.kind === "seed" ? `s${s.division ?? ""}:${s.seed}` : s.kind === "team" ? `t${s.team}` : `${s.kind}${s.bracket}`,
    );
    if (new Set(ids).size !== ids.length) fail(`${at}: the same seed or team is used twice.`);

    const s = raw.schedule;
    if (!isObj(s) || !Array.isArray(s.dates) || !s.dates.every(isDate) || new Set(s.dates).size !== s.dates.length || s.dates.length > 31)
      return fail(`${at}: dates must be different YYYY-MM-DD days.`);
    if (!isTime(s.startTime)) fail(`${at}: the start time must look like 18:30.`);
    if (s.startTimes !== undefined && !(Array.isArray(s.startTimes) && s.startTimes.every(isTime)))
      fail(`${at}: each date's start time must look like 18:30.`);
    if (!Number.isInteger(s.minutesPerSet) || (s.minutesPerSet as number) < 1 || (s.minutesPerSet as number) > 120)
      fail(`${at}: minutes per set is 1 to 120.`);

    const f = raw.format;
    let format: PlayoffBracket["format"];
    if (isObj(f) && "all" in f) format = { all: parseFormat(f.all, at) };
    else if (isObj(f) && isObj(f.byRound)) {
      const valid = new Set(roundsOf(kind, size, raw.reset === true, raw.thirdPlace === true).map((r) => r.key));
      const byRound: Record<string, MatchFormat> = {};
      for (const [k, v] of Object.entries(f.byRound)) {
        if (!valid.has(k)) fail(`${at}: there is no round "${k}".`);
        byRound[k] = parseFormat(v, `${at} ${k}`);
      }
      format = { byRound };
    } else return fail(`${at}: set one format for the bracket or one per round.`);

    return {
      key: raw.key as string,
      name,
      kind,
      size,
      thirdPlace: kind === "single" && raw.thirdPlace === true,
      reset: kind === "double" && raw.reset === true,
      seeds,
      format,
      schedule: {
        dates: s.dates as string[],
        startTime: s.startTime as string,
        ...(s.startTimes !== undefined && {
          startTimes: (s.dates as string[]).map((_, n) => (s.startTimes as string[])[n] ?? (s.startTime as string)),
        }),
        minutesPerSet: s.minutesPerSet as number,
      },
    };
  });

  const byKey = new Map(out.map((b) => [b.key, b]));
  if (byKey.size !== out.length) fail("Two brackets have the same key.");
  const refs = (b: PlayoffBracket) => b.seeds.flatMap((s) => (s.kind === "championOf" || s.kind === "runnerUpOf" ? [s.bracket] : []));
  for (const b of out) {
    for (const r of refs(b)) {
      if (r === b.key) fail(`"${b.name}" can't take a seed from itself.`);
      const target = byKey.get(r);
      if (!target) fail(`"${b.name}" takes a seed from "${r}", which isn't in the list.`);
    }
  }
  topoSort(out); // throws on a cycle
  return out;
}

/** Brackets in an order where each comes after the brackets it takes a seed from; throws on a cycle. */
function topoSort(config: PlayoffConfig): PlayoffConfig {
  const done = new Set<string>();
  const out: PlayoffBracket[] = [];
  const visiting = new Set<string>();
  const visit = (b: PlayoffBracket) => {
    if (done.has(b.key)) return;
    if (visiting.has(b.key)) fail(`"${b.name}" takes seeds in a circle.`);
    visiting.add(b.key);
    for (const s of b.seeds) {
      if (s.kind !== "championOf" && s.kind !== "runnerUpOf") continue;
      const t = config.find((x) => x.key === s.bracket);
      if (t) visit(t);
    }
    visiting.delete(b.key);
    done.add(b.key);
    out.push(b);
  };
  config.forEach(visit);
  return out;
}

/** "Quarterfinal" -> "Quarterfinals" when a round has several games. */
const plural = (name: string, n: number) => (n > 1 && /(final|Play-in)$/.test(name) ? `${name}s` : name);

/** A bracket's rounds, in play order, for the per-round format editor. Keys match brackets.ts' roundKeyOf. */
export function roundsOf(kind: "single" | "double", size: number, reset: boolean, thirdPlace: boolean): { key: string; name: string }[] {
  const entrants = Array.from({ length: size }, (_, i): Entrant => ({ kind: "seed", seed: i + 1 }));
  const ms = buildBrackets([{ key: "x", name: "x", kind, entrants, bestOf: 1, grandFinalReset: reset, thirdPlace }]);
  const rounds = new Map<string, { name: string; count: number }>();
  for (const m of ms) {
    const key = roundKeyOf(m);
    if (rounds.has(key)) {
      rounds.get(key)!.count++;
      continue;
    }
    rounds.set(key, { name: roundName(m, ms), count: 1 });
  }
  const order = (k: string) => (k === "3RD" ? "F9" : k).replace(/^W/, "A").replace(/^L/, "B").replace(/^F/, "C");
  return [...rounds.entries()]
    .sort(([a], [b]) => order(a).localeCompare(order(b), undefined, { numeric: true }))
    .map(([key, r]) => ({ key, name: plural(r.name, r.count) }));
}

/** Formats per round for a smaller bracket, matched from the end: its final keeps the final's format. */
function fitFormat(b: PlayoffBracket, size: number): PlayoffBracket["format"] {
  if ("all" in b.format) return b.format;
  const rounds = (n: number, part: string) => roundsOf(b.kind, n, b.reset, b.thirdPlace).filter((r) => r.key.startsWith(part)).length;
  const byRound: Record<string, MatchFormat> = {};
  for (const [key, f] of Object.entries(b.format.byRound)) {
    const part = key[0];
    const gone = part === "W" || part === "L" ? rounds(b.size, part) - rounds(size, part) : 0;
    if (!gone) byRound[key] = f;
    else if (Number(key.slice(1)) > gone) byRound[`${part}${Number(key.slice(1)) - gone}`] = f;
  }
  return { byRound };
}

/**
 * The playoffs a season with this many teams can play. A bracket whose seeds are partly past the last team gets smaller;
 * one left with fewer than two teams is skipped (its only team goes straight on to where its winner would have gone).
 * `divisions`: how many teams each has, for seeds that name one.
 */
export function fitPlayoffs(config: PlayoffConfig, teamCount: number, divisions?: number[]): { config: PlayoffConfig; skipped: string[] } {
  const fitted = new Map<string, PlayoffBracket>();
  /** Skipped brackets, with the one team each still had */
  const alone = new Map<string, SeedPick | undefined>();
  for (const b of topoSort(config)) {
    const seeds = b.seeds.flatMap((s): SeedPick[] => {
      if (s.kind === "seed") return s.seed <= (s.division === undefined ? teamCount : (divisions?.[s.division] ?? 0)) ? [s] : [];
      if (s.kind === "team" || !alone.has(s.bracket)) return [s];
      const team = alone.get(s.bracket);
      return s.kind === "championOf" && team ? [team] : [];
    });
    if (seeds.length < 2) alone.set(b.key, seeds[0]);
    else
      fitted.set(
        b.key,
        seeds.length === b.size ? { ...b, seeds } : { ...b, seeds, size: seeds.length, format: fitFormat(b, seeds.length) },
      );
  }
  return {
    config: config.flatMap((b) => fitted.get(b.key) ?? []),
    skipped: config.filter((b) => alone.has(b.key)).map((b) => b.name),
  };
}

/** Whether saved playoff games no longer match the brackets they came from: teams joined or left since. */
export function playoffsOutdated(fitted: PlayoffConfig, saved: Pick<BracketMatch, "home" | "away">[]): boolean {
  const seeds = (list: { kind: string; seed?: number; division?: number }[]) =>
    [...new Set(list.flatMap((s) => (s.kind === "seed" ? [`${s.division ?? ""}:${s.seed}`] : [])))].sort().join();
  return saved.length > 0 && seeds(fitted.flatMap((b) => b.seeds)) !== seeds(saved.flatMap((m) => [m.home, m.away]));
}

/** Config -> bracket definitions, in an order brackets.ts can build. */
export function toBracketDefs(config: PlayoffConfig): BracketDef[] {
  const byKey = new Map(config.map((b) => [b.key, b]));
  return topoSort(config).map((b): BracketDef => {
    const entrants = b.seeds.map((s): Entrant => {
      if (s.kind === "seed" || s.kind === "team") return s;
      const viaReset = byKey.get(s.bracket)?.reset || undefined;
      return { kind: s.kind, bracket: s.bracket, ...(viaReset && { viaReset }) };
    });
    return {
      key: b.key,
      name: b.name,
      kind: b.kind,
      entrants,
      bestOf: 1,
      thirdPlace: b.thirdPlace,
      grandFinalReset: b.reset,
      ...("all" in b.format ? { format: b.format.all } : { roundFormats: b.format.byRound }),
    };
  });
}

export interface BracketResult {
  champion?: string;
  runnerUp?: string;
}

/**
 * "Fill playoff seeds": swaps seed and bracket-result entrants for team ids. standings are team ids best first.
 * Anything not known yet stays as it is.
 */
export function fillSeeds(defs: BracketDef[], standings: string[], results: Map<string, BracketResult> = new Map()): BracketDef[] {
  return defs.map((d) => ({
    ...d,
    entrants: d.entrants.map((e): Entrant => {
      if (e.kind === "seed") {
        const team = standings[e.seed - 1];
        return team ? { kind: "team", team } : e;
      }
      if (e.kind === "championOf" || e.kind === "runnerUpOf") {
        const r = results.get(e.bracket);
        const team = e.kind === "championOf" ? r?.champion : r?.runnerUp;
        return team ? { kind: "team", team } : e;
      }
      return e;
    }),
  }));
}

export interface PlacedGame {
  date: string;
  /** "HH:MM" */
  startsAt: string;
  /** 0-based */
  court: number;
}

/** "18:30" → 1110 */
export const minutesInto = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/**
 * Gives each match a date, start time and court. Matches are ordered by how deep they sit in the bracket (a match
 * comes after every match feeding it). The ordered games are cut into equal runs, one per date: earlier rounds land
 * on earlier dates and each date is filled before the next. Within a date a game starts when its feeding games
 * (on that date) have ended and a court is free; a game lasts minutesPerSet x the most sets its format allows.
 * An if-necessary game (the reset) goes on the date of the game before it, after it. Feeders outside `matches`
 * (another bracket) are ignored: place that bracket on a later date. Courts already `taken` (by other brackets, in
 * minutes of the day) are worked around. Throws if a game would run past midnight.
 */
export function placePlayoffGames(
  matches: BracketMatch[],
  opts: PlayoffBracket["schedule"] & { courts: number; taken?: { date: string; court: number; from: number; to: number }[] },
): Map<string, PlacedGame> {
  const { dates, minutesPerSet } = opts;
  if (!dates.length) fail("Pick at least one date for the playoffs.");
  const times = dates.map((_, i) => opts.startTimes?.[i] ?? opts.startTime);
  if (!times.every(isTime)) fail("The start time must look like 18:30.");
  const courts = Math.max(1, Math.floor(opts.courts) || 1);
  const taken = [...(opts.taken ?? [])].sort((a, b) => a.from - b.from);
  const starts = times.map(minutesInto);
  const inSet = new Map(matches.map((m) => [m.key, m]));
  const feeders = new Map<string, string[]>(
    matches.map((m) => [
      m.key,
      [m.home, m.away].flatMap((x) => ((x.kind === "winner" || x.kind === "loser") && inSet.has(x.match) ? [x.match] : [])),
    ]),
  );
  const depth = new Map<string, number>();
  const depthOf = (key: string): number => {
    if (!depth.has(key)) depth.set(key, 1 + Math.max(-1, ...feeders.get(key)!.map(depthOf)));
    return depth.get(key)!;
  };
  const rank = (m: BracketMatch) => [m.ifNecessary ? 1 : 0, depthOf(m.key), m.bracket, m.part, m.round, m.position] as const;
  const sorted = [...matches].sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  });
  const regular = sorted.filter((m) => !m.ifNecessary);
  const per = Math.max(1, Math.ceil(regular.length / dates.length));
  const dateOf = new Map<string, number>(regular.map((m, i) => [m.key, Math.floor(i / per)]));
  for (const m of sorted.filter((x) => x.ifNecessary)) {
    dateOf.set(m.key, Math.max(0, ...feeders.get(m.key)!.map((k) => dateOf.get(k) ?? 0)));
  }

  const out = new Map<string, PlacedGame>();
  const end = new Map<string, number>();
  const free = starts.map((start) => Array<number>(courts).fill(start));
  for (const m of sorted) {
    const d = dateOf.get(m.key)!;
    const length = minutesPerSet * m.format.sets;
    const ready = Math.max(
      starts[d],
      // Not before an earlier round, which working around another bracket could leave waiting
      ...sorted.flatMap((o) =>
        o.bracket === m.bracket && o.part === m.part && o.round < m.round && end.has(o.key) && dateOf.get(o.key) === d
          ? [end.get(o.key)! - minutesPerSet * o.format.sets]
          : [],
      ),
      ...feeders
        .get(m.key)!
        .filter((k) => inSet.has(k) && dateOf.get(k) === d)
        .map((k) => end.get(k)!),
    );
    const open = free[d].map((from, court) => {
      let at = Math.max(from, ready);
      for (const t of taken) if (t.date === dates[d] && t.court === court && t.from < at + length && at < t.to) at = t.to;
      return at;
    });
    const at = Math.min(...open);
    // Of the courts open first, the one that's been free longest
    const court = open.reduce((best, x, i) => (x === at && (best < 0 || free[d][i] < free[d][best]) ? i : best), -1);
    const finish = at + length;
    if (finish > 24 * 60) fail("The playoff games run past midnight: add a date, start earlier or use more venues.");
    free[d][court] = finish;
    end.set(m.key, finish);
    out.set(m.key, { date: dates[d], startsAt: hhmm(at), court });
  }
  // Side by side with the third-place game, the final gets the first venue (demo finding 18, Dec 26)
  for (const m of sorted.filter((x) => x.key.endsWith(":3RD"))) {
    const third = out.get(m.key)!;
    const final = sorted.find(
      (x) =>
        x.bracket === m.bracket &&
        x.part === "winners" &&
        !sorted.some((y) => feeders.get(y.key)!.includes(x.key) && !y.key.endsWith(":3RD")),
    );
    const at = final && out.get(final.key)!;
    if (at && at.date === third.date && at.startsAt === third.startsAt && at.court > third.court && final.format.sets === m.format.sets)
      [at.court, third.court] = [third.court, at.court];
  }
  return out;
}

/** A placed playoff game, for the checks below. */
export interface PlacedMatch {
  key: string;
  bracket: string;
  part: BracketMatch["part"];
  round: number;
  /** "Gold · Semifinal 1" */
  name: string;
  /** An instant (ISO) */
  startsAt: string | null;
  minutes: number;
  court: string | null;
  home: Source;
  away: Source;
}

type Spot = Pick<PlacedMatch, "key" | "name" | "startsAt" | "minutes" | "court">;
const from = (g: Spot) => Date.parse(g.startsAt!);
const to = (g: Spot) => from(g) + g.minutes * 60_000;

/**
 * Games that start before one they wait for is over, their own bracket's or another's (the Toilet Bowl before the Finals
 * its winner goes on to), and rounds out of order: one of a bracket's games starting after a later round's has.
 * `only`: just the problems one of these games is part of.
 */
export function outOfOrder(games: PlacedMatch[], only?: Set<string>): { key: string; text: string }[] {
  const byKey = new Map(games.map((g) => [g.key, g]));
  return games.flatMap((g) => {
    if (!g.startsAt) return [];
    const feeders = new Set([g.home, g.away].flatMap((s) => (s.kind === "winner" || s.kind === "loser" ? [s.match] : [])));
    const waits = [...feeders].flatMap((key) => {
      const before = byKey.get(key);
      if (!before?.startsAt || to(before) <= from(g) || (only && !only.has(key) && !only.has(g.key))) return [];
      return [{ key: g.key, text: `${g.name} can't start until ${before.name} is over: its teams come from there.` }];
    });
    const early = games.filter(
      (o) =>
        o.bracket === g.bracket &&
        o.part === g.part &&
        o.round < g.round &&
        o.startsAt &&
        from(o) > from(g) &&
        !feeders.has(o.key) &&
        (!only || only.has(o.key) || only.has(g.key)),
    );
    return [...waits, ...early.map((o) => ({ key: g.key, text: `${g.name} can't start before ${o.name}: earlier rounds go first.` }))];
  });
}

/** Games at one venue at the same time, by game. `only`: just these games'. */
export function doubleBooked(games: Spot[], only?: Set<string>): { key: string; text: string }[] {
  const placed = games.filter((g) => g.startsAt && g.court);
  return placed.flatMap((g) =>
    (only && !only.has(g.key) ? [] : placed)
      .filter((o) => o !== g && o.court === g.court && from(o) < to(g) && from(g) < to(o))
      .map((o) => ({ key: g.key, text: `That venue is taken then by ${o.name}.` })),
  );
}
