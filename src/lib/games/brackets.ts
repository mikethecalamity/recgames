/**
 * The bracket engine, shared by league playoffs and (later) tournaments. Pure.
 *
 * A bracket is built from its entrants, in seed order. An entrant is a standings seed, a fixed team, or the
 * loser of a match in another bracket, so linked brackets (the Toilet Bowl fed by the Finals' first-round
 * losers) need nothing special: build both together and the links are just sources.
 *
 * Byes are worked out once, when the brackets are built: a match with an empty side disappears and its
 * winner source passes straight through (its loser is empty, which can empty matches further on).
 *
 * Every match records where its two teams come from. featuresOf() turns that into "winner goes to match X,
 * home side" pointers, which is what the database stores and save_match_result follows.
 */
import { ordinal } from "../ordinal";
import { validFormat, type MatchFormat, type Side } from "./sets";

export type Source =
  /** `division`: its position in the season's list, from 0; the seed is then the place in that division */
  | { kind: "seed"; seed: number; division?: number }
  | { kind: "team"; team: string }
  | { kind: "winner"; match: string }
  | { kind: "loser"; match: string }
  | { kind: "bye" };

/** Shorthand for a bracket's entrants: every loser of one round of another bracket, top to bottom. */
export type Entrant =
  | Source
  | { kind: "losersOf"; bracket: string; round: number }
  /** The winner (or runner-up) of another whole bracket: "Toilet Bowl winner" as the Finals' 4th seed */
  | { kind: "championOf"; bracket: string; viaReset?: boolean }
  | { kind: "runnerUpOf"; bracket: string; viaReset?: boolean };

export type BracketKind = "single" | "double";
export type Part = "winners" | "losers" | "final";

export interface BracketDef {
  key: string;
  name: string;
  kind: BracketKind;
  entrants: Entrant[];
  /** Match length for this bracket: best of 1, 3, 5… */
  bestOf: number;
  /** Whole-bracket format that replaces bestOf (e.g. a fixed one-set game) */
  format?: MatchFormat;
  /** Format per round key ("W1", "L2", "F1", "F2", "3RD", see roundKeyOf); rounds not listed use format / bestOf */
  roundFormats?: Record<string, MatchFormat>;
  /** Single elimination: semifinal losers play for third */
  thirdPlace?: boolean;
  /** Double elimination: a second final if the losers-bracket team wins the first */
  grandFinalReset?: boolean;
}

export interface BracketMatch {
  /** Unique across all brackets built together: "<bracket>:W1-2", "<bracket>:L3-1", "<bracket>:F1" */
  key: string;
  bracket: string;
  part: Part;
  /** 1-based within its part, renumbered after byes so there are no empty rounds */
  round: number;
  /** 1-based, top to bottom within the round */
  position: number;
  home: Source;
  away: Source;
  format: MatchFormat;
  /** Played only if needed (grand final reset) */
  ifNecessary?: boolean;
}

/** A match's round key, for per-round formats: "W2" winners round 2, "L1", "F1" final, "F2" second final, "3RD" third place. */
export const roundKeyOf = (m: BracketMatch) =>
  m.key.endsWith(":3RD") ? "3RD" : m.part === "final" ? `F${m.round}` : `${m.part === "winners" ? "W" : "L"}${m.round}`;

export const matchKey = (bracket: string, part: Part, round: number, position: number) =>
  `${bracket}:${part === "winners" ? "W" : part === "losers" ? "L" : "F"}${part === "final" ? position : `${round}-${position}`}`;

/** Standard seed positions: 1 v 8, 4 v 5, 2 v 7, 3 v 6 for eight, so the top seeds meet last. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));
const BYE: Source = { kind: "bye" };

function formatOf(def: BracketDef): MatchFormat {
  if (def.format) {
    if (!validFormat(def.format)) throw new Error(`${def.name}: that match format isn't valid.`);
    return def.format;
  }
  if (!Number.isInteger(def.bestOf) || def.bestOf < 1 || def.bestOf % 2 === 0) throw new Error(`${def.name}: best of needs an odd number.`);
  return { kind: "best_of", sets: def.bestOf };
}

/** The winners side (or a whole single-elimination bracket): returns matches by round. */
function winnersSide(def: BracketDef, entrants: Source[]): BracketMatch[][] {
  const size = nextPow2(entrants.length);
  const order = seedOrder(size);
  const format = formatOf(def);
  const rounds: BracketMatch[][] = [];
  const first: BracketMatch[] = [];
  for (let i = 0; i < size / 2; i++) {
    const [a, b] = [order[2 * i], order[2 * i + 1]].map((s) => entrants[s - 1] ?? BYE);
    first.push({
      key: matchKey(def.key, "winners", 1, i + 1),
      bracket: def.key,
      part: "winners",
      round: 1,
      position: i + 1,
      home: a,
      away: b,
      format,
    });
  }
  rounds.push(first);
  for (let r = 2; rounds[rounds.length - 1].length > 1; r++) {
    const prev = rounds[rounds.length - 1];
    const round: BracketMatch[] = [];
    for (let i = 0; i < prev.length / 2; i++) {
      round.push({
        key: matchKey(def.key, "winners", r, i + 1),
        bracket: def.key,
        part: "winners",
        round: r,
        position: i + 1,
        home: { kind: "winner", match: prev[2 * i].key },
        away: { kind: "winner", match: prev[2 * i + 1].key },
        format,
      });
    }
    rounds.push(round);
  }
  return rounds;
}

function single(def: BracketDef, entrants: Source[]): BracketMatch[] {
  const rounds = winnersSide(def, entrants);
  const out = rounds.flat();
  const semis = rounds[rounds.length - 2];
  if (def.thirdPlace && semis?.length === 2) {
    out.push({
      key: `${def.key}:3RD`,
      bracket: def.key,
      part: "final",
      round: 1,
      position: 2,
      home: { kind: "loser", match: semis[0].key },
      away: { kind: "loser", match: semis[1].key },
      format: formatOf(def),
    });
  }
  return out;
}

function double(def: BracketDef, entrants: Source[]): BracketMatch[] {
  const wb = winnersSide(def, entrants);
  const format = formatOf(def);
  const k = wb.length;
  const lb: BracketMatch[][] = [];
  const lbMatch = (round: number, position: number, home: Source, away: Source): BracketMatch => ({
    key: matchKey(def.key, "losers", round, position),
    bracket: def.key,
    part: "losers",
    round,
    position,
    home,
    away,
    format,
  });
  const loser = (m: BracketMatch): Source => ({ kind: "loser", match: m.key });
  const winner = (m: BracketMatch): Source => ({ kind: "winner", match: m.key });

  if (k >= 2) {
    // Losers round 1: first-round losers play each other
    lb.push(
      wb[0].reduce<BracketMatch[]>((acc, m, i) => (i % 2 ? acc : [...acc, lbMatch(1, i / 2 + 1, loser(m), loser(wb[0][i + 1]))]), []),
    );
    for (let j = 2; j <= k; j++) {
      // Drop-in round: survivors meet the losers of winners round j (order flipped every other time, to
      // keep teams that just played apart)
      const prev = lb[lb.length - 1];
      const dropping = j % 2 === 0 ? [...wb[j - 1]].reverse() : wb[j - 1];
      lb.push(prev.map((m, i) => lbMatch(lb.length + 1, i + 1, winner(m), loser(dropping[i]))));
      if (j < k) {
        const cur = lb[lb.length - 1];
        lb.push(
          cur.reduce<BracketMatch[]>(
            (acc, m, i) => (i % 2 ? acc : [...acc, lbMatch(lb.length + 1, i / 2 + 1, winner(m), winner(cur[i + 1]))]),
            [],
          ),
        );
      }
    }
  }
  const wbFinal = wb[k - 1][0];
  const lbChampion: Source = lb.length ? winner(lb[lb.length - 1][0]) : loser(wbFinal);
  const gf: BracketMatch = {
    key: matchKey(def.key, "final", 1, 1),
    bracket: def.key,
    part: "final",
    round: 1,
    position: 1,
    home: winner(wbFinal),
    away: lbChampion,
    format,
  };
  const out = [...wb.flat(), ...lb.flat(), gf];
  if (def.grandFinalReset) {
    out.push({
      key: matchKey(def.key, "final", 2, 2),
      bracket: def.key,
      part: "final",
      round: 2,
      position: 1,
      home: { kind: "winner", match: gf.key },
      away: { kind: "loser", match: gf.key },
      format,
      ifNecessary: true,
    });
  }
  return out;
}

/** Replaces matches with an empty side by what they pass on, until none are left. */
function collapseByes(matches: BracketMatch[]): BracketMatch[] {
  let list = matches;
  for (;;) {
    const idx = list.findIndex((m) => m.home.kind === "bye" || m.away.kind === "bye");
    if (idx < 0) return list;
    const m = list[idx];
    const passWinner = m.home.kind === "bye" ? m.away : m.home; // a bye if both sides are
    const swap = (s: Source): Source => {
      if (s.kind === "winner" && s.match === m.key) return passWinner;
      if (s.kind === "loser" && s.match === m.key) return BYE;
      return s;
    };
    list = list.filter((_, i) => i !== idx).map((x) => ({ ...x, home: swap(x.home), away: swap(x.away) }));
  }
}

/** Renumbers rounds and positions inside each bracket part after byes have removed matches. */
function renumber(matches: BracketMatch[]): BracketMatch[] {
  const groups = new Map<string, BracketMatch[]>();
  for (const m of matches) {
    const g = `${m.bracket}|${m.part}`;
    groups.set(g, [...(groups.get(g) ?? []), m]);
  }
  const out = new Map<string, BracketMatch>();
  for (const list of groups.values()) {
    const rounds = [...new Set(list.map((m) => m.round))].sort((a, b) => a - b);
    for (const m of list) {
      const inRound = list.filter((x) => x.round === m.round).sort((a, b) => a.position - b.position);
      out.set(m.key, { ...m, round: rounds.indexOf(m.round) + 1, position: inRound.indexOf(m) + 1 });
    }
  }
  return matches.map((m) => out.get(m.key)!);
}

/**
 * Builds brackets together, so one can take another's losers. Each bracket must come after the brackets
 * it takes losers from.
 */
export function buildBrackets(defs: BracketDef[]): BracketMatch[] {
  const keys = new Set<string>();
  const raw: BracketMatch[] = [];
  for (const def of defs) {
    if (!/^[a-z0-9-]+$/.test(def.key)) throw new Error(`Bracket key "${def.key}": use lowercase letters, numbers and dashes.`);
    if (keys.has(def.key)) throw new Error(`Two brackets are called "${def.key}".`);
    keys.add(def.key);
    const entrants = def.entrants.flatMap((e): Source[] => {
      if (e.kind === "championOf" || e.kind === "runnerUpOf") {
        const final = finalOf(raw, e.bracket, defs, e.viaReset);
        if (!final) throw new Error(`${def.name}: "${e.bracket}" has to come before it in the list of brackets.`);
        return [{ kind: e.kind === "championOf" ? "winner" : "loser", match: final.key }];
      }
      if (e.kind !== "losersOf") return [e];
      const from = raw.filter((m) => m.bracket === e.bracket && m.part === "winners" && m.round === e.round);
      if (!from.length) throw new Error(`${def.name}: no round ${e.round} in "${e.bracket}" to take losers from.`);
      return from.sort((a, b) => a.position - b.position).map((m) => ({ kind: "loser", match: m.key }));
    });
    if (entrants.length < 2) throw new Error(`${def.name} needs at least 2 teams.`);
    raw.push(...(def.kind === "single" ? single(def, entrants) : double(def, entrants)));
  }
  const built = renumber(collapseByes(raw));
  const byKey = new Map(defs.map((d) => [d.key, d]));
  return built.map((m) => {
    const f = byKey.get(m.bracket)?.roundFormats?.[roundKeyOf(m)];
    if (!f) return m;
    if (!validFormat(f)) throw new Error(`${byKey.get(m.bracket)!.name}: the format for ${roundKeyOf(m)} isn't valid.`);
    return { ...m, format: f };
  });
}

/** Where each match's winner and loser go next: the database's feed pointers. */
export interface Feed {
  winnerTo?: { match: string; side: Side };
  loserTo?: { match: string; side: Side };
}

export function feedsOf(matches: BracketMatch[]): Map<string, Feed> {
  const feeds = new Map<string, Feed>(matches.map((m) => [m.key, {}]));
  for (const m of matches) {
    for (const side of ["home", "away"] as const) {
      const s = m[side];
      if (s.kind === "winner") feeds.get(s.match)!.winnerTo = { match: m.key, side };
      if (s.kind === "loser") feeds.get(s.match)!.loserTo = { match: m.key, side };
    }
  }
  return feeds;
}

export interface MatchOutcome {
  winner: string;
  loser: string;
}

/**
 * Who is in each match so far, given the seeded teams (seed n = seeds[n - 1]) and the results in. A side
 * is null until the match feeding it is decided. A reset final shows as not needed once the winners-side
 * team takes the first final.
 */
export function resolveBrackets(
  matches: BracketMatch[],
  seeds: string[],
  results: Map<string, MatchOutcome>,
): Map<string, { home: string | null; away: string | null; needed: boolean }> {
  const teamOf = (s: Source): string | null => {
    switch (s.kind) {
      case "seed":
        return seeds[s.seed - 1] ?? null;
      case "team":
        return s.team;
      case "winner":
        return results.get(s.match)?.winner ?? null;
      case "loser":
        return results.get(s.match)?.loser ?? null;
      case "bye":
        return null;
    }
  };
  const out = new Map<string, { home: string | null; away: string | null; needed: boolean }>();
  for (const m of matches) {
    let needed = true;
    if (m.ifNecessary && m.home.kind === "winner") {
      const first = matches.find((x) => x.key === (m.home as { match: string }).match);
      const r = first && results.get(first.key);
      const firstHome = first && teamOf(first.home);
      if (r && firstHome && r.winner === firstHome) needed = false;
    }
    out.set(m.key, { home: teamOf(m.home), away: teamOf(m.away), needed });
  }
  return out;
}

/**
 * A round's name. Single elimination counts back from the end: Final, Semifinal, Quarterfinal, Round of 16. A first
 * round that isn't full is the "Play-in" when under half of it is played (9 teams: 8 v 9), else the "First round".
 * Double elimination says which side it's on, and only its last game is the "Final".
 */
export function roundName(m: BracketMatch, matches: BracketMatch[]): string {
  const own = matches.filter((x) => x.bracket === m.bracket);
  if (m.key.endsWith(":3RD")) return "Third place";
  if (m.part === "final") return m.ifNecessary ? "Final game 2 (if needed)" : "Final";
  const last = Math.max(...own.filter((x) => x.part === m.part).map((x) => x.round));
  if (own.some((x) => x.part === "final" && !x.key.endsWith(":3RD"))) {
    const side = m.part === "winners" ? "Winners" : "Losers";
    return m.round === last ? `${side} final` : `${side} round ${m.round}`;
  }
  const full = 2 ** (last - m.round);
  const games = own.filter((x) => x.part === m.part && x.round === m.round).length;
  if (games < full / 2) return "Play-in";
  if (full === 1) return "Final";
  if (full === 2) return "Semifinal";
  if (full === 4) return "Quarterfinal";
  return games < full ? "First round" : `Round of ${full * 2}`;
}

/** One game's name: its round, numbered when the round has several. "Semifinal 1", "Winners round 1, game 2". */
export function gameName(m: BracketMatch, matches: BracketMatch[]): string {
  const name = roundName(m, matches);
  const several = matches.some((x) => x.key !== m.key && x.bracket === m.bracket && x.part === m.part && x.round === m.round);
  if (m.part === "final" || !several) return name;
  return /^(Play-in|Semifinal|Quarterfinal)$/.test(name) ? `${name} ${m.position}` : `${name}, game ${m.position}`;
}

/**
 * The match that decides a bracket's winner: the last winners-side round (single elimination) or the final (double).
 * A double-elimination bracket with a reset final can't feed another bracket, since its winner may come from either
 * final.
 */
function finalOf(matches: BracketMatch[], bracket: string, defs: BracketDef[], viaReset?: boolean): BracketMatch | null {
  const def = defs.find((d) => d.key === bracket);
  const own = matches.filter((m) => m.bracket === bracket);
  if (!def || !own.length) return null;
  if (def.kind === "double") {
    // viaReset: point at the reset game; whoever records results settles it with the first final's winner when it isn't needed
    if (def.grandFinalReset && viaReset) return own.find((m) => m.ifNecessary) ?? null;
    if (def.grandFinalReset) throw new Error(`${def.name} has a reset final, so its winner can't be placed in another bracket yet.`);
    return own.find((m) => m.part === "final") ?? null;
  }
  const winners = own.filter((m) => m.part === "winners");
  const last = Math.max(...winners.map((m) => m.round));
  return winners.find((m) => m.round === last) ?? null;
}

/**
 * Who won the whole thing, once it's decided: the winner of the bracket the top seed plays in, or of the bracket that
 * one's winner goes on to. The Toilet Bowl doesn't count.
 */
export function champions(matches: BracketMatch[], results: Map<string, { winner: string; homeWon: boolean }>): string[] {
  const keys = [...new Set(matches.map((m) => m.bracket))];
  const own = (key: string) => matches.filter((m) => m.bracket === key);
  const topSeed = keys.filter((k) => own(k).some((m) => [m.home, m.away].some((s) => s.kind === "seed" && s.seed === 1)));
  const last = (key: string): BracketMatch[] => {
    const finals = own(key).filter((m) => m.part === "final" && !m.key.endsWith(":3RD"));
    if (finals.length) return finals.sort((a, b) => a.round - b.round);
    return own(key)
      .filter((m) => m.part === "winners")
      .sort((a, b) => b.round - a.round)
      .slice(0, 1);
  };
  const winnerOf = (key: string, seen: string[] = []): string | null => {
    const deciding = last(key);
    const next = matches.find(
      (m) => m.bracket !== key && [m.home, m.away].some((s) => s.kind === "winner" && deciding.some((d) => d.key === s.match)),
    );
    if (next && !seen.includes(next.bracket)) return winnerOf(next.bracket, [...seen, key]);
    const [first, reset] = deciding.map((m) => results.get(m.key));
    // With a second final, the first only settles it when the unbeaten (home) team wins
    if (deciding.length > 1) return reset?.winner ?? (first?.homeWon ? first.winner : null);
    return first?.winner ?? null;
  };
  const from = topSeed.length ? topSeed : keys.length === 1 ? keys : [];
  return [...new Set(from.map((k) => winnerOf(k)).filter((t) => t !== null))];
}

/**
 * A side that isn't known yet, for display: "Seed 3", "Winner of Semifinal 1", "Loser of Winners round 1, game 2". From
 * a bracket other than `within` (the game's own) it's that bracket's result: "Winner of Toilet Bowl". `divisions`: their
 * names, for "1st, North".
 */
export function describeSource(
  s: Source,
  matches: BracketMatch[],
  bracketNames?: Map<string, string>,
  within?: string,
  divisions?: string[],
): string {
  switch (s.kind) {
    case "seed":
      return s.division === undefined ? `Seed ${s.seed}` : divisionSeed(s.seed, divisions?.[s.division] ?? `Division ${s.division + 1}`);
    case "team":
      return "Team";
    case "bye":
      return "Bye";
    case "winner":
    case "loser": {
      const m = matches.find((x) => x.key === s.match);
      if (!m) return s.kind === "winner" ? "Winner" : "Loser";
      // Another bracket only ever sends its winner or runner-up
      const bracketName = m.bracket === within ? undefined : bracketNames?.get(m.bracket);
      if (bracketName) return `${s.kind === "winner" ? "Winner" : "Runner-up"} of ${bracketName}`;
      return `${s.kind === "winner" ? "Winner" : "Loser"} of ${gameName(m, matches)}`;
    }
  }
}

/** "1st, North" */
export const divisionSeed = (seed: number, division: string) => `${ordinal(seed)}, ${division}`;

/** Whether a team of this division could still get into a game: some seed behind it is that division's, or anyone's. */
export function openTo(division: number, game: BracketMatch, matches: BracketMatch[], seen = new Set<string>()): boolean {
  if (seen.has(game.key)) return false;
  seen.add(game.key);
  return [game.home, game.away].some((s) => {
    if (s.kind === "seed") return s.division === undefined || s.division === division;
    if (s.kind !== "winner" && s.kind !== "loser") return s.kind === "team";
    const from = matches.find((m) => m.key === s.match);
    return !!from && openTo(division, from, matches, seen);
  });
}

/**
 * Whether a bracket's second final is played: "yes" once the losers' side won the first, "no" once the unbeaten team
 * did, "maybe" until then. Null for every other game.
 */
export function secondFinal(
  game: { if_necessary?: boolean | null; home_source: Source | null },
  rows: { bracket_key: string | null; home_team_id: string | null; winner_team_id: string | null }[],
): "yes" | "no" | "maybe" | null {
  if (!game.if_necessary) return null;
  const from = game.home_source?.kind === "winner" ? game.home_source.match : null;
  const first = rows.find((r) => r.bracket_key === from);
  return !first?.winner_team_id ? "maybe" : first.winner_team_id === first.home_team_id ? "no" : "yes";
}

/** A playoff game as the database keeps it. */
export interface BracketRow {
  bracket_key: string | null;
  part: BracketMatch["part"] | null;
  bracket_round: number | null;
  position: number | null;
  home_source: Source | null;
  away_source: Source | null;
  if_necessary: boolean;
  format: "fixed" | "best_of";
  sets: number;
}

/** A playoff game's row (its bracket columns filled) as the bracket functions take it. */
export const bracketMatch = (r: BracketRow): BracketMatch => ({
  key: r.bracket_key!,
  bracket: r.bracket_key!.split(":")[0],
  part: r.part!,
  round: r.bracket_round!,
  position: r.position!,
  home: r.home_source ?? { kind: "bye" },
  away: r.away_source ?? { kind: "bye" },
  format: { kind: r.format, sets: r.sets },
  ...(r.if_necessary && { ifNecessary: true }),
});

/** The same, from a season's saved bracket games. */
export const championsOf = (
  rows: (BracketRow & { status: string; home_team_id: string | null; winner_team_id: string | null })[],
): string[] =>
  champions(
    rows.map(bracketMatch),
    new Map(
      rows
        .filter((r) => (r.status === "final" || r.status === "forfeit") && r.winner_team_id)
        .map((r) => [r.bracket_key!, { winner: r.winner_team_id!, homeWon: r.winner_team_id === r.home_team_id }]),
    ),
  );
