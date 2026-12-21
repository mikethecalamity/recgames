/**
 * Fills the league's playoff brackets from a file's playoff rows: seeds from the imported standings, then each score
 * goes to the one open bracket game between those two teams, in time order, winners and losers moving on. A row that
 * doesn't fit is listed, never forced. Teams are named by their season names here; the database swaps in ids. Pure.
 */
import { buildBrackets, resolveBrackets, roundName, type BracketMatch, type MatchOutcome } from "./games/brackets";
import type { ImportedGame, Issue } from "./games/schedule-import";
import { parsePlayoffs, toBracketDefs, type PlayoffConfig } from "./games/playoffs";
import { buildSeasonPlayoffs, seedStandings, type BracketRow, type MatchRow, type PlayedMatch } from "./games/season-playoffs";
import { forfeitSummary, summarizeSets, validFormat, type MatchFormat, type SetScore, type Side } from "./games/sets";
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
}

export interface PlayoffInput {
  rows: (ImportedGame & { courtKey: string | null; venueKey?: string | null })[];
  /** The league's playoffs JSON, unchecked */
  config: unknown;
  regular: ImportedGame[];
  teams: { name: string; division: string | null }[];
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
};

type Row = PlayoffInput["rows"][number] & { bracketKey: string };

/** The configured format if the scores finish it, else what they show (best of, then every set counts). Null: no winner. */
function playedFormat(row: ImportedGame, configured: MatchFormat): { format: MatchFormat; winner: Side } | null {
  if (row.status === "forfeit") return { format: configured, winner: row.forfeitWinner! };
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
export function seedsFromGames(built: BracketMatch[], rows: Row[], standings: string[]): string[] | null {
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
      if (m.bracket !== row.bracketKey || used.has(m.key) || !state.get(m.key)!.needed) continue;
      for (const [home, away] of [
        [row.home, row.away],
        [row.away, row.home],
      ]) {
        const next = [...seeds];
        const bind = (side: "home" | "away", team: string) => {
          const source = m[side];
          if (source.kind !== "seed") return state.get(m.key)![side] === team;
          if (next[source.seed - 1]) return next[source.seed - 1] === team;
          if (next.includes(team)) return false;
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

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/^the /, "")
    .replace(/[^a-z0-9]/g, "")
    .replace(/s$/, "");

export function planPlayoffs(input: PlayoffInput, close: (a: string, b: string) => boolean): PlayoffPlan {
  const { rows, sport, answers } = input;
  if (!rows.length) return none;
  const names = [...new Map(rows.map((r) => [r.bracket!.toLowerCase(), r.bracket!])).values()];
  let config: PlayoffConfig;
  try {
    config = parsePlayoffs(input.config ?? []);
  } catch {
    config = [];
  }
  const plan: PlayoffPlan = { ...none, questions: [], warnings: [], missing: [], summary: [] };

  // ------------------------------------------------------------------------------------------------ names
  const keyOf = new Map<string, string>();
  for (const name of names) {
    const low = name.toLowerCase();
    const exact = config.find((b) => b.name.toLowerCase() === low || b.key === low || squash(b.name) === squash(name));
    if (exact) {
      keyOf.set(low, exact.key);
      continue;
    }
    const near = config.filter(
      (b) => close(b.name, name) || squash(name).includes(squash(b.name)) || squash(b.name).includes(squash(name)),
    );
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
  if (off.length) plan.warnings.push({ line: off[0].line, message: `${off.length} cancelled or postponed playoff games are left out.` });
  let matched: Row[] = rows
    .filter((r) => !off.includes(r))
    .flatMap((r) => {
      const bracketKey = keyOf.get(r.bracket!.toLowerCase());
      return bracketKey ? [{ ...r, bracketKey }] : [];
    })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.line - b.line);
  if (!matched.length) return plan;

  // ------------------------------------------------------------------------------------------------ brackets and seeds
  let built: BracketMatch[];
  try {
    built = buildBrackets(toBracketDefs(config));
  } catch (e) {
    plan.warnings.push({
      line: matched[0].line,
      message: `The league's playoffs can't be built, so these games are left out: ${(e as Error).message}`,
    });
    return plan;
  }
  const divisionId = (d: string | null) => d?.toLowerCase() ?? null;
  const played: PlayedMatch[] = input.regular.filter(scored).map((g) => ({
    home_team_id: g.home,
    away_team_id: g.away,
    status: g.status as "final" | "forfeit",
    format: input.format.kind,
    sets: input.format.sets,
    winner_team_id: g.forfeitWinner ? (g.forfeitWinner === "home" ? g.home : g.away) : null,
    match_sets: g.sets.map((s) => ({ home_points: s.home, away_points: s.away })),
  }));
  const standings = seedStandings(
    input.teams.map((t) => ({ id: t.name, division_id: divisionId(t.division) })),
    played,
    input.tiebreakers,
    sport.scoring === "sets" ? "sets" : "wins",
    sport.ties,
  ).all;

  // Brackets the admin chose to leave unscored
  const skipped = new Set(config.filter((b) => answers[`fit:${b.key}`] === "skip").map((b) => b.key));
  matched = matched.filter((r) => !skipped.has(r.bracketKey));
  let seeds = standings;
  let result = walk(built, seeds, matched);
  if (result.misfits.length) {
    const fromGames = seedsFromGames(built, matched, standings);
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
    [],
  );
  const regularDone = !input.regular.some((g) => g.status === "scheduled");
  const withRows = new Set(matched.map((r) => r.bracketKey));
  // Seeds go into a bracket with games, and into the rest once the regular season is over (not ones left unscored)
  const seeded = (bracket: string) => !skipped.has(bracket) && (withRows.has(bracket) || regularDone);
  const matches = season.matches.map((m): PlayoffSave["matches"][number] => {
    const seat = (s: MatchRow["home_source"], known: string | null) =>
      s.kind === "seed" && seeded(m.bracket) ? (seeds[s.seed - 1] ?? null) : known;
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
      const rounds = (m: BracketMatch) => Math.max(...own.filter((x) => x.part === m.part).map((x) => x.round));
      return {
        name: b.name,
        champion: (last && result.results.get(last.key)?.winner) ?? null,
        games: [...result.assigned]
          .filter(([key]) => own.some((m) => m.key === key))
          .map(([key, { row }]) => {
            const m = own.find((x) => x.key === key)!;
            const sum = row.forfeitWinner ? forfeitSummary(row.forfeitWinner, m.format) : null;
            return {
              round: roundName(m, rounds(m)),
              home: row.home,
              away: row.away,
              result: sum
                ? `${sum.winner === "home" ? row.away : row.home} forfeited`
                : row.sets.map((s) => `${s.home}-${s.away}`).join(", "),
            };
          }),
      };
    });
  return plan;
}
