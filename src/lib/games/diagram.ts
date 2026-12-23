/** A bracket's match rows as the drawing's games: the season page and the import preview both use this. Pure. */
import { LAST } from "../venue-label";
import type { DiagramGame, DiagramSide } from "@/app/[org]/bracket-diagram";
import { secondFinal, type BracketMatch, type Source } from "./brackets";

export interface DiagramRow {
  bracket_key: string | null;
  part: BracketMatch["part"] | null;
  bracket_round: number | null;
  position: number | null;
  home_team_id: string | null;
  away_team_id: string | null;
  home_source: Source | null;
  away_source: Source | null;
  home_sets: number | null;
  away_sets: number | null;
  winner_team_id: string | null;
  status: string;
  if_necessary?: boolean | null;
  /** Sorts the games in play order */
  starts_at: string | null;
}

export interface DiagramWords<R> {
  team: (id: string) => string;
  href?: (id: string) => string;
  source: (s: Source) => string;
  when: (row: R) => string | null;
  court: (row: R) => string | null;
}

const PART: Record<BracketMatch["part"], number> = { winners: 0, losers: 1, final: 2 };

/** One bracket's games: numbered in play order; a line stands for "winner of" inside the bracket. */
export function diagramGames<R extends DiagramRow>(own: R[], words: DiagramWords<R>): DiagramGame[] {
  // A second final that wasn't needed isn't drawn
  const sorted = own
    .filter((r) => secondFinal(r, own) !== "no")
    .sort(
      (a, c) =>
        (a.starts_at ?? LAST).localeCompare(c.starts_at ?? LAST) ||
        PART[a.part!] - PART[c.part!] ||
        a.bracket_round! - c.bracket_round! ||
        a.position! - c.position!,
    );
  const number = new Map(sorted.map((r, i) => [r.bracket_key!, i + 1]));
  // The bracket's winner: the last game played of its final, or its last winners' round. Nobody yet while a second final is on
  const finals = own.filter((r) => r.part === "final" && !r.bracket_key!.endsWith(":3RD"));
  const lastWinners = Math.max(0, ...own.filter((r) => r.part === "winners").map((r) => r.bracket_round!));
  const deciding = finals.length ? finals : own.filter((r) => r.part === "winners" && r.bracket_round === lastWinners);
  const last = deciding
    .filter((r) => !r.if_necessary || secondFinal(r, own) === "yes")
    .sort((a, c) => c.bracket_round! - a.bracket_round!)[0];
  const champion = last?.winner_team_id ?? null;
  return sorted.map((g) => {
    const sideOf = (s: "home" | "away"): DiagramSide => {
      const id = g[`${s}_team_id`];
      const src = g[`${s}_source`];
      const inside = src && (src.kind === "winner" || src.kind === "loser") && number.has(src.match) ? src : null;
      const played = g.status === "final" || g.status === "forfeit";
      return {
        label: id
          ? words.team(id)
          : inside
            ? `${inside.kind === "winner" ? "Winner" : "Loser"} of ${number.get(inside.match)}`
            : src
              ? words.source(src)
              : "To be set",
        pending: !id,
        href: id ? words.href?.(id) : undefined,
        score: played ? g[`${s}_sets`] : null,
        won: !!id && g.winner_team_id === id,
        lost: played && !!id && !!g.winner_team_id && g.winner_team_id !== id,
        champion: !!id && id === champion,
        from: inside?.kind === "winner" ? inside.match : null,
      };
    };
    return {
      key: g.bracket_key!,
      part: g.part!,
      round: g.bracket_round!,
      number: number.get(g.bracket_key!)!,
      ifNecessary: !!g.if_necessary,
      waiting: !!g.if_necessary && secondFinal(g, own) !== "yes",
      when: words.when(g),
      court: words.court(g),
      home: sideOf("home"),
      away: sideOf("away"),
    };
  });
}
