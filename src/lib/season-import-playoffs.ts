/**
 * Fills the league's playoff brackets from a file's playoff rows: seeds from the imported standings, then each score
 * goes to the one open bracket game between those two teams, in time order, winners and losers moving on. A row that
 * doesn't fit is listed, never forced. Teams are named by their season names here; the database swaps in ids. Pure.
 */
import {
  buildBrackets,
  divisionSeed,
  resolveBrackets,
  gameName,
  type BracketMatch,
  type MatchOutcome,
  type Source,
} from "./games/brackets";
import type { ImportedGame, Issue } from "./games/schedule-import";
import { combine, isCombined, parsePlayoffs, seasonBrackets, toBracketDefs, turnOf, type PlayoffConfig } from "./games/playoffs";
import { buildSeasonPlayoffs, standingsMatches, type BracketRow, type MatchRow, type PlayedMatch } from "./games/season-playoffs";
import { forfeitSummary, summarizeSets, validFormat, type MatchFormat, type SetScore, type Side } from "./games/sets";
import { standings as standingRows } from "./games/standings";
import type { Sport } from "./games/sports";
import type { Tiebreaker } from "./games/standings";
import type { Question } from "./season-import";

export interface PlayoffResult {
  key: string;
  status: "final" | "forfeit";
  sets: SetScore[];
  forfeit_winner: Side | null;
}

export interface PlayoffSave {
  brackets: BracketRow[];
  /** home_team_id and away_team_id hold team names; court_id the plan's court key, venue its venue key when no court */
  matches: (MatchRow & { venue?: string | null })[];
  /** In the order they were played */
  results: PlayoffResult[];
  /** Who ends up in every game, for the database to check itself against */
  expected: { key: string; home: string | null; away: string | null }[];
}

export interface PlayoffPlan {
  save: PlayoffSave | null;
  questions: Question[];
  warnings: Issue[];
  /** Bracket names in the file that the league has no bracket for */
  missing: string[];
  seeding: "standings" | "games";
  summary: { name: string; champion: string | null; games: { round: string; home: string; away: string; result: string }[] }[];
  ready: boolean;
  /** Playoff rows that aren't saved, each with why */
  leftOut: { line: number; home: string; away: string; bracket: string; why: LeftOut }[];
  /** Team names in standings order, and in the order the brackets were seeded */
  standings: string[];
  seeds: string[];
  /** With divisions, what each place in those two lists is: "1st, North" */
  seats?: string[];
  /** The season's own setup, when the file shows the divisions shared one playoff */
  own?: PlayoffConfig;
  /** Things to look at that leave nothing out: a short match, no champion */
  notes: string[];
}

export type LeftOut = "cancelled" | "no_bracket" | "skipped" | "misfit";

export interface PlayoffInput {
  rows: (ImportedGame & { courtKey: string | null; venueKey?: string | null })[];
  /** The league's playoffs JSON, unchecked */
  config: unknown;
  /** format: only where a match didn't play the season's full format */
  regular: (ImportedGame & { format?: MatchFormat })[];
  /** Short matches are still waiting on an answer, so the standings aren't known */
  short?: boolean;
  /** Two or more divisions: each has its own standings, and the brackets are one set for all or one each */
  teams: { name: string; division?: string }[];
  format: MatchFormat;
  sport: Sport;
  tiebreakers: Tiebreaker[];
  answers: Record<string, string>;
  courtKeys: string[];
}

const none: PlayoffPlan = {
  save: null,
  questions: [],
  warnings: [],
  missing: [],
  seeding: "standings",
  summary: [],
  ready: true,
  leftOut: [],
  standings: [],
  seeds: [],
  notes: [],
};

type Round = "final" | "semi" | "quarter" | "third";
type Row = PlayoffInput["rows"][number] & { bracketKey: string; round?: Round };

/** The round a Type word names, if it names one rather than a bracket. */
function roundOfName(name: string): Round | null {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/(match|game)(es|s)?$/, "");
  if (/^semi(final)?s?$/.test(s)) return "semi";
  if (/^quarter(final)?s?$/.test(s)) return "quarter";
  if (/^(third|3rd)place$/.test(s)) return "third";
  return /^(finals?|championship)$/.test(s) ? "final" : null;
}

/** The round of a bracket's game. A double-elimination bracket only has a nameable final. */
function gameRound(built: BracketMatch[], m: BracketMatch): Round | null {
  if (m.part === "losers") return null;
  if (m.part === "winners" && built.some((x) => x.bracket === m.bracket && x.part === "losers")) return null;
  const rounds = Math.max(...built.filter((x) => x.bracket === m.bracket && x.part === m.part).map((x) => x.round));
  if (m.part === "final") return m.key.endsWith(":3RD") ? "third" : "final";
  return (["final", "semi", "quarter"] as const)[rounds - m.round] ?? null;
}

const fitsRound = (built: BracketMatch[], row: Row, m: BracketMatch) => !row.round || gameRound(built, m) === row.round;

/** The configured format if the scores finish it, else what they show (best of, then every set counts). Null: no winner. */
function playedFormat(row: ImportedGame, configured: MatchFormat): { format: MatchFormat; winner: Side } | null {
  if (row.status === "forfeit") return { format: configured, winner: row.forfeitWinner! };
  if (row.winnerOnly) return { format: { kind: "best_of", sets: 1 }, winner: row.sets[0].home ? "home" : "away" };
  const won = (side: Side) => row.sets.filter((s) => (side === "home" ? s.home > s.away : s.away > s.home)).length;
  const tries: MatchFormat[] = [
    configured,
    { kind: "best_of", sets: Math.max(won("home"), won("away")) * 2 - 1 },
    { kind: "fixed", sets: row.sets.length },
  ];
  for (const format of tries) {
    if (!validFormat(format)) continue;
    const s = summarizeSets(row.sets, format);
    if (s.complete && s.winner) return { format, winner: s.winner };
  }
  return null;
}

const scored = (r: ImportedGame) => r.status === "final" || r.status === "forfeit";

interface Walk {
  assigned: Map<string, { row: Row; flipped: boolean; format: MatchFormat }>;
  results: Map<string, MatchOutcome>;
  misfits: Row[];
}

/** A reset that isn't needed stands as the first final's result, for whatever it feeds. */
function settle(built: BracketMatch[], results: Map<string, MatchOutcome>, played: BracketMatch, home: string | null) {
  const reset = built.find((m) => m.ifNecessary && m.home.kind === "winner" && m.home.match === played.key);
  const r = results.get(played.key);
  if (reset && r && r.winner === home) results.set(reset.key, r);
}

function walk(built: BracketMatch[], seeds: string[], rows: Row[]): Walk {
  const out: Walk = { assigned: new Map(), results: new Map(), misfits: [] };
  for (const row of rows) {
    const state = resolveBrackets(built, seeds, out.results);
    const game = built.find((m) => {
      const s = state.get(m.key)!;
      return (
        m.bracket === row.bracketKey &&
        !out.assigned.has(m.key) &&
        s.needed &&
        fitsRound(built, row, m) &&
        ((s.home === row.home && s.away === row.away) || (s.home === row.away && s.away === row.home))
      );
    });
    const played = game && scored(row) ? playedFormat(row, game.format) : null;
    if (!game || (scored(row) && !played)) {
      out.misfits.push(row);
      continue;
    }
    const teams = state.get(game.key)!;
    out.assigned.set(game.key, { row, flipped: teams.home !== row.home, format: played?.format ?? game.format });
    if (played) {
      const winner = played.winner === "home" ? row.home : row.away;
      out.results.set(game.key, { winner, loser: winner === row.home ? row.away : row.home });
      settle(built, out.results, game, teams.home);
    }
  }
  return out;
}

/**
 * The seeding the games themselves show, when exactly one set of matchups fits every row. Seedings that only swap who
 * is which side of the same game count as one; the one nearest the standings is kept. Null = none, or more than one.
 */
export function seedsFromGames(
  built: BracketMatch[],
  rows: Row[],
  standings: string[],
  /** Whether a team can have a seed: only its division's */
  allowed: (seed: number, team: string) => boolean = () => true,
): string[] | null {
  const brackets = new Set(rows.map((r) => r.bracketKey));
  const needed = built.flatMap((m) =>
    brackets.has(m.bracket) ? [m.home, m.away].flatMap((s) => (s.kind === "seed" ? [s.seed] : [])) : [],
  );
  const fits = new Map<string, { seeds: string[]; off: number }>();
  let nodes = 0;
  const search = (i: number, seeds: string[], results: Map<string, MatchOutcome>, used: Map<string, string>) => {
    if (fits.size > 1 || ++nodes > 20_000) return;
    if (i === rows.length) {
      if (needed.some((n) => !seeds[n - 1])) return;
      const key = [...used]
        .map(([g, pair]) => `${g}=${pair}`)
        .sort()
        .join(";");
      const off = seeds.reduce((sum, t, n) => sum + (t ? Math.abs(standings.indexOf(t) - n) : 0), 0);
      if (!fits.has(key) || off < fits.get(key)!.off) fits.set(key, { seeds, off });
      return;
    }
    const row = rows[i];
    const state = resolveBrackets(built, seeds, results);
    for (const m of built) {
      if (m.bracket !== row.bracketKey || used.has(m.key) || !state.get(m.key)!.needed || !fitsRound(built, row, m)) continue;
      for (const [home, away] of [
        [row.home, row.away],
        [row.away, row.home],
      ]) {
        const next = [...seeds];
        const bind = (side: "home" | "away", team: string) => {
          const source = m[side];
          if (source.kind !== "seed") return state.get(m.key)![side] === team;
          if (next[source.seed - 1]) return next[source.seed - 1] === team;
          if (next.includes(team) || !allowed(source.seed, team)) return false;
          next[source.seed - 1] = team;
          return true;
        };
        if (!bind("home", home) || !bind("away", away)) continue;
        const played = scored(row) ? playedFormat(row, m.format) : null;
        if (scored(row) && !played) continue;
        const after = new Map(results);
        if (played) {
          const winner = played.winner === "home" ? row.home : row.away;
          after.set(m.key, { winner, loser: winner === row.home ? row.away : row.home });
          settle(built, after, m, home);
        }
        search(i + 1, next, after, new Map(used).set(m.key, [home, away].sort().join(" v ")));
      }
    }
  };
  search(0, [], new Map(), new Map());
  return nodes <= 20_000 && fits.size === 1 ? [...fits.values()][0].seeds : null;
}

const SEP = "\n";
const permutations = (list: string[]): string[][] =>
  list.length <= 1
    ? [list]
    : list.length > 6
      ? [list]
      : list.flatMap((x) => permutations(list.filter((y) => y !== x)).map((r) => [x, ...r]));

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/^the /, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/s$/, "");

export function planPlayoffs(input: PlayoffInput, close: (a: string, b: string) => boolean): PlayoffPlan {
  const placed = new Set<number>();
  const why = new Map<number, LeftOut>();
  const plan = draft(input, close, placed, why);
  const leftOut = input.rows
    .filter((r) => !plan.save || !placed.has(r.line))
    .map((r) => ({ line: r.line, home: r.home, away: r.away, bracket: r.bracket!, why: why.get(r.line) ?? ("no_bracket" as const) }));
  return { ...plan, leftOut };
}

/** Fills `placed` with the lines that went into a game, and `why` for the ones that didn't. */
function draft(input: PlayoffInput, close: (a: string, b: string) => boolean, placed: Set<number>, why: Map<number, LeftOut>): PlayoffPlan {
  const { sport, answers } = input;
  if (!input.rows.length) return none;
  const divisions = [...new Set(input.teams.flatMap((t) => t.division ?? []))];
  const split = divisions.length > 1;
  const divisionOf = new Map(input.teams.map((t) => [t.name, t.division]));
  let config: PlayoffConfig;
  let own: PlayoffConfig | undefined;
  let each = false;
  try {
    const setup = parsePlayoffs(input.config ?? []);
    // A game between two divisions says they shared the playoffs
    if (split && !isCombined(setup) && input.rows.some((r) => divisionOf.get(r.home) !== divisionOf.get(r.away)))
      own = combine(setup, divisions.length);
    each = split && !isCombined(own ?? setup);
    const sizes = divisions.map((name) => ({ name, teams: input.teams.filter((t) => t.division === name).length }));
    config = seasonBrackets(own ?? setup, input.teams.length, split ? sizes : null).config;
  } catch {
    config = [];
  }
  // Each division's own brackets: "Finals" between two North teams is "North · Finals"
  const prefix = (name: string) => (each ? divisions.map((d) => `${d} · `).find((d) => name.startsWith(d)) : undefined) ?? "";
  const rows = input.rows.map((r) => {
    const division = divisionOf.get(r.home);
    const known = config.some((b) => squash(b.name) === squash(r.bracket!) || b.name.toLowerCase() === r.bracket!.toLowerCase());
    return each && division && !known ? { ...r, bracket: `${division} · ${r.bracket}` } : r;
  });
  const names = [...new Map(rows.map((r) => [r.bracket!.toLowerCase(), r.bracket!])).values()];
  const plan: PlayoffPlan = { ...none, questions: [], warnings: [], missing: [], summary: [], notes: [], own };

  // ------------------------------------------------------------------------------------------------ names
  const keyOf = new Map<string, string>();
  let tree: BracketMatch[];
  try {
    // Seeds are places in one list here; with divisions it takes them in turn (1st North, 1st South, 2nd North…)
    const flat = (s: Source): Source => (s.kind === "seed" ? { kind: "seed", seed: turnOf(s, divisions.length) } : s);
    tree = buildBrackets(toBracketDefs(config)).map((m) => ({ ...m, home: flat(m.home), away: flat(m.away) }));
  } catch (e) {
    plan.warnings.push({
      line: rows[0].line,
      message: `The league's playoffs can't be built, so these games are left out: ${(e as Error).message}`,
    });
    return plan;
  }
  // "Semifinals" or "Quarterfinals" in the file means "Finals" there is a round too, not just a bracket's name
  const byRound = names.some((n) => ["semi", "quarter", "third"].includes(roundOfName(n.slice(prefix(n).length)) ?? ""));
  const roundFor = new Map<string, Round>();
  for (const name of names) {
    const low = name.toLowerCase();
    const exact = config.find((b) => b.name.toLowerCase() === low || b.key === low || squash(b.name) === squash(name));
    // Within a division, its brackets go by the names in the setup
    const mine = config
      .filter((b) => prefix(b.name) === prefix(name))
      .map((b) => ({ key: b.key, name: b.name.slice(prefix(b.name).length) }));
    const said = name.slice(prefix(name).length);
    const round = roundOfName(said);
    if (round && (round !== "final" || byRound || !exact)) roundFor.set(low, round);
    if (exact) {
      keyOf.set(low, exact.key);
      continue;
    }
    // "Gold Semifinals" and "Gold Finals" are games of Gold. "Gold Finals" may be on every game, so it isn't held to a round.
    const part =
      /^(.+?)[\s:–-]+((?:semi|quarter)[\s-]?finals?|semis?|quarters?|(?:third|3rd) place|finals?|championship)(?: (?:match|game)(?:es|s)?)?$/i.exec(
        said,
      );
    const owner = part && mine.find((b) => squash(b.name) === squash(part[1]));
    if (owner) {
      const named = roundOfName(part[2]);
      if (named && named !== "final") roundFor.set(low, named);
      keyOf.set(low, owner.key);
      continue;
    }
    // A round goes to the bracket named like the final round, or else the only one that has it
    let near = round
      ? mine.filter((b) => tree.some((m) => m.bracket === b.key && gameRound(tree, m) === round))
      : mine.filter((b) => close(b.name, said) || squash(said).includes(squash(b.name)) || squash(b.name).includes(squash(said)));
    if (round) {
      const named = near.filter((b) => roundOfName(b.name) === "final");
      if (named.length === 1) near = named;
      if (near.length === 1) {
        keyOf.set(low, near[0].key);
        continue;
      }
    }
    if (!near.length) {
      plan.missing.push(name);
      continue;
    }
    const answer = answers[`name:${low}`];
    const choice = answer === "skip" || near.some((b) => b.key === answer) ? answer : null;
    plan.questions.push({
      key: `name:${low}`,
      label: `Which bracket is "${name}"?`,
      choice,
      options: [...near.map((b) => ({ value: b.key, label: b.name })), { value: "skip", label: "Leave these games out" }],
    });
    if (!choice) plan.ready = false;
    else if (choice !== "skip") keyOf.set(low, choice);
  }
  const off = rows.filter((r) => r.status === "cancelled" || r.status === "postponed");
  for (const r of off) why.set(r.line, "cancelled");
  if (off.length) plan.warnings.push({ line: off[0].line, message: `${off.length} cancelled or postponed playoff games are left out.` });
  let matched: Row[] = rows
    .filter((r) => !off.includes(r))
    .flatMap((r) => {
      const bracketKey = keyOf.get(r.bracket!.toLowerCase());
      return bracketKey ? [{ ...r, bracketKey, round: roundFor.get(r.bracket!.toLowerCase()) }] : [];
    })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.line - b.line);
  if (!matched.length) return plan;

  // ------------------------------------------------------------------------------------------------ brackets and seeds
  const built = tree;
  // Standings aren't known until the short matches are answered
  if (input.short) return { ...plan, ready: false };
  const played: PlayedMatch[] = input.regular
    .filter((g) => scored(g) && !g.exhibition)
    .map((g) => ({
      home_team_id: g.home,
      away_team_id: g.away,
      status: g.status as "final" | "forfeit",
      format: (g.format ?? input.format).kind,
      sets: (g.format ?? input.format).sets,
      winner_team_id: g.forfeitWinner ? (g.forfeitWinner === "home" ? g.home : g.away) : null,
      match_sets: g.sets.map((s) => ({ home_points: s.home, away_points: s.away })),
    }));
  const tables = (split ? divisions : [undefined]).map((division) =>
    standingRows(
      input.teams
        .filter((t) => !split || t.division === division)
        .map((t) => t.name)
        // As the database lists them, for teams level on everything
        .sort((a, b) => a.localeCompare(b, "en")),
      standingsMatches(played, sport.ties),
      input.tiebreakers,
      sport.scoring === "sets" ? "sets" : "wins",
    ),
  );
  /** A place in a table → its place in the one list, from 0. A smaller division leaves gaps */
  const seatOf = (table: number, i: number) => i * tables.length + table;
  const standings: string[] = [];
  tables.forEach((t, n) => t.forEach((r, i) => (standings[seatOf(n, i)] = r.team)));
  if (split)
    plan.seats = Array.from({ length: standings.length }, (_, i) =>
      divisionSeed(Math.floor(i / divisions.length) + 1, divisions[i % divisions.length]),
    );

  // Brackets the admin chose to leave unscored
  const skipped = new Set(config.filter((b) => answers[`fit:${b.key}`] === "skip").map((b) => b.key));
  for (const r of matched) if (skipped.has(r.bracketKey)) why.set(r.line, "skipped");
  matched = matched.filter((r) => !skipped.has(r.bracketKey));
  let seeds = standings;
  const regularDone = !input.regular.some((g) => g.status === "scheduled" && !g.exhibition);
  const withRows = new Set(matched.map((r) => r.bracketKey));
  // Seeds go into a bracket with games, and into the rest once the regular season is over (not ones left unscored)
  const seeded = (bracket: string) => !skipped.has(bracket) && (withRows.has(bracket) || regularDone);

  // Teams level at the end of the standings: the games may settle who was seeded where, else it's asked
  const tied = tables.flatMap((table, n) =>
    [...new Set(table.filter((r) => r.tied).map((r) => r.rank))].map((rank) => ({
      table: n,
      rank,
      key: split ? `tie:${divisions[n]}:${rank}` : `tie:${rank}`,
      teams: table.filter((r) => r.rank === rank).map((r) => r.team),
    })),
  );
  const orders = tied.map((t) => permutations(t.teams));
  if (tied.length && matched.length && orders.reduce((n, o) => n * o.length, 1) <= 720) {
    let choices: string[][][] = [[]];
    for (const list of orders) choices = choices.flatMap((c) => list.map((o) => [...c, o]));
    const fitting = choices.flatMap((choice) => {
      const order = [...standings];
      choice.forEach((teams, i) => teams.forEach((t, j) => (order[seatOf(tied[i].table, tied[i].rank - 1 + j)] = t)));
      const w = walk(built, order, matched);
      if (w.misfits.length) return [];
      const state = resolveBrackets(built, order, w.results);
      const seats = built.filter((m) => seeded(m.bracket)).map((m) => [state.get(m.key)!.home, state.get(m.key)!.away].sort().join("|"));
      return [{ choice, order, seats: seats.join(";") }];
    });
    const answered = fitting.filter((f) =>
      f.choice.every((teams, i) => {
        const a = answers[tied[i].key];
        return !a || a === teams.join(SEP);
      }),
    );
    if (answered.length) {
      seeds = answered[0].order;
      tied.forEach((t, i) => {
        // Ask only about a group whose order changes who plays whom
        const key = t.key;
        const open = new Set(answered.map((f) => f.seats)).size > 1 && new Set(answered.map((f) => f.choice[i].join(SEP))).size > 1;
        if (!open && !answers[key]) return;
        plan.questions.push({
          key,
          label: `${t.teams.join(" and ")} are level for ${split ? `${divisions[t.table]}'s ` : ""}seeds ${t.rank} to ${t.rank + t.teams.length - 1}. What order were they seeded in?`,
          choice: answers[key] ?? null,
          options: [...new Set(fitting.map((f) => f.choice[i].join(SEP)))].map((v) => ({ value: v, label: v.split(SEP).join(", ") })),
        });
        if (open) plan.ready = false;
      });
    }
  }
  let result = walk(built, seeds, matched);
  if (result.misfits.length) {
    const fromGames = seedsFromGames(
      built,
      matched,
      standings,
      (seed, team) => !split || divisionOf.get(team) === divisions[(seed - 1) % divisions.length],
    );
    const wanted = Object.entries(answers).some(([k, v]) => k.startsWith("fit:") && v === "seeds");
    if (fromGames && wanted) {
      seeds = fromGames;
      plan.seeding = "games";
      result = walk(built, seeds, matched);
    }
    const bad = new Set(result.misfits.map((r) => r.bracketKey));
    // Keep the choice on screen once it's made
    for (const key of new Set([...bad, ...(plan.seeding === "games" ? matched.map((r) => r.bracketKey) : [])])) {
      const name = config.find((b) => b.key === key)!.name;
      plan.questions.push({
        key: `fit:${key}`,
        label: bad.has(key) ? `${name}: the games don't fit the seeds from the standings` : `${name}: seeds`,
        choice: plan.seeding === "games" ? "seeds" : null,
        options: [
          ...(fromGames ? [{ value: "seeds", label: "Use the seeds the games show" }] : []),
          { value: "skip", label: "Import without this bracket's scores" },
        ],
      });
    }
    for (const r of result.misfits.slice(0, 20))
      plan.warnings.push({
        line: r.line,
        message: `${r.home} vs ${r.away} doesn't fit an open ${config.find((b) => b.key === r.bracketKey)!.name} game${scored(r) ? " (or has no winner)" : ""}.`,
      });
    if (bad.size) plan.ready = false;
  }
  for (const r of result.misfits) why.set(r.line, "misfit");
  for (const { row } of result.assigned.values()) placed.add(row.line);
  plan.standings = standings;
  plan.seeds = seeds;
  for (const key of skipped) {
    const name = config.find((b) => b.key === key)!.name;
    plan.questions.push({
      key: `fit:${key}`,
      label: `${name}: scores left out`,
      choice: "skip",
      options: [
        { value: "skip", label: "Import without this bracket's scores" },
        { value: "", label: "Try again" },
      ],
    });
  }

  // ------------------------------------------------------------------------------------------------ what to save
  const season = buildSeasonPlayoffs(
    config.map((b) => ({ ...b, schedule: { ...b.schedule, dates: [] } })),
    [],
  );
  const matches = season.matches.map((m): PlayoffSave["matches"][number] => {
    const seat = (s: MatchRow["home_source"], known: string | null) =>
      s.kind === "seed" && seeded(m.bracket) ? (seeds[turnOf(s, divisions.length) - 1] ?? null) : known;
    const at = result.assigned.get(m.key);
    return {
      ...m,
      home_team_id: seat(m.home_source, m.home_team_id),
      away_team_id: seat(m.away_source, m.away_team_id),
      ...(at && {
        format: at.format.kind,
        sets: at.format.sets,
        plays_on: at.row.date,
        time: at.row.time,
        court_id: at.row.courtKey && input.courtKeys.includes(at.row.courtKey) ? at.row.courtKey : null,
        venue: at.row.courtKey ? null : (at.row.venueKey ?? null),
      }),
    };
  });
  const bySeat = (side: "home" | "away", m: BracketMatch) => {
    const s = m[side];
    if (s.kind === "seed") return seeded(m.bracket) ? (seeds[s.seed - 1] ?? null) : null;
    if (s.kind === "team") return s.team;
    if (s.kind === "winner") return result.results.get(s.match)?.winner ?? null;
    if (s.kind === "loser") return result.results.get(s.match)?.loser ?? null;
    return null;
  };
  const results: PlayoffResult[] = [...result.assigned]
    .filter(([, a]) => scored(a.row))
    .map((entry) => {
      const [key, { row }] = entry;
      const configured = built.find((m) => m.key === key)!.format;
      // Only a game too short for the league's setup: a sweep or a fifth set is just how it went
      const least = configured.kind === "best_of" ? Math.ceil(configured.sets / 2) : configured.sets;
      if (!row.winnerOnly && row.status === "final" && row.sets.length < least) {
        const name = config.find((b) => b.key === row.bracketKey)!.name;
        const setup = configured.kind === "best_of" ? `best of ${configured.sets}` : `${configured.sets} sets`;
        const message = `${name} is set up as ${setup} here; the file shows ${row.sets.length} set${row.sets.length === 1 ? "" : "s"}, saved that way.`;
        plan.warnings.push({ line: row.line, message });
        plan.notes.push(`${row.home} vs ${row.away}: ${message}`);
      }
      return entry;
    })
    .map(([key, { row, flipped }]) => ({
      key,
      status: row.status as "final" | "forfeit",
      sets: flipped ? row.sets.map((s) => ({ home: s.away, away: s.home })) : row.sets,
      forfeit_winner: row.forfeitWinner && flipped ? (row.forfeitWinner === "home" ? "away" : "home") : row.forfeitWinner,
    }));
  // Every bracket with games was left out: save none of them
  if (!matched.length) return plan;
  plan.save = {
    brackets: season.brackets,
    matches,
    results,
    expected: built.map((m) => ({ key: m.key, home: bySeat("home", m), away: bySeat("away", m) })),
  };

  // ------------------------------------------------------------------------------------------------ for the review
  plan.summary = config
    .filter((b) => withRows.has(b.key))
    .map((b) => {
      const own = built.filter((m) => m.bracket === b.key);
      const last =
        own.find((m) => m.ifNecessary) ??
        (b.kind === "double"
          ? own.find((m) => m.part === "final")
          : own.filter((m) => m.part === "winners").sort((x, y) => y.round - x.round)[0]);
      return {
        name: b.name,
        champion: (last && result.results.get(last.key)?.winner) ?? null,
        games: [...result.assigned]
          .filter(([key]) => own.some((m) => m.key === key))
          .map(([key, { row }]) => {
            const m = own.find((x) => x.key === key)!;
            const sum = row.forfeitWinner ? forfeitSummary(row.forfeitWinner, m.format) : null;
            return {
              round: gameName(m, own),
              home: row.home,
              away: row.away,
              result: sum
                ? `${sum.winner === "home" ? row.away : row.home} forfeited`
                : row.sets.map((s) => `${s.home}-${s.away}`).join(", "),
            };
          }),
      };
    });
  for (const b of plan.summary)
    if (!b.champion) {
      const message = `${b.name} has no champion: the file doesn't show its deciding game.`;
      plan.warnings.push({ line: matched[0].line, message });
      plan.notes.push(message);
    }
  return plan;
}
