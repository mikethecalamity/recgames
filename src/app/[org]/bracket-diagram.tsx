/** One side of a game: who (a team, or what it waits on) and their sets once it's played. */
export interface DiagramSide {
  label: string;
  /** Grey: a placeholder rather than a team */
  pending: boolean;
  score: number | null;
  won: boolean;
  /** Lost this game: struck through */
  lost: boolean;
  /** The bracket's winner: highlighted on every line they played */
  champion: boolean;
  /** The game whose winner plays here, when that game is drawn in this bracket (a line joins them) */
  from: string | null;
}
export interface DiagramGame {
  key: string;
  part: "winners" | "losers" | "final";
  round: number;
  /** "(3)" next to the game, so "Loser of 3" reads on the losers' side */
  number: number;
  ifNecessary: boolean;
  when: string | null;
  home: DiagramSide;
  away: DiagramSide;
}

const ROW = 34; // one team's line
const GAP = 0.6; // extra rows after a game with new lines, so its date clears the next names
const COL = 190; // one round
const LINE = 150; // a team's line
const TOP = 28;
const MAX_CHARS = 22;

const cut = (s: string) => (s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS - 1)}…` : s);

/**
 * A classic bracket like printed ones: each team sits on a line, a game's two lines are joined on the right, and the
 * winner's line runs into the next round. Winners' side on top, losers' side below, the final to the right; the
 * if-needed final is dashed. Black on white (white on black in dark mode) via currentColor.
 */
export function BracketDiagram({ games }: { games: DiagramGame[] }) {
  const byKey = new Map(games.map((g) => [g.key, g]));
  const fed = new Set(games.flatMap((g) => [g.home.from, g.away.from]).filter(Boolean));
  const maxRound = (part: DiagramGame["part"]) => Math.max(0, ...games.filter((g) => g.part === part).map((g) => g.round));
  const finalCol = Math.max(maxRound("winners"), maxRound("losers"));
  const col = (g: DiagramGame) => (g.part === "final" ? finalCol + g.round - 1 : g.round - 1);

  // Each side's line gets a row: a side fed by a drawn game sits level with that game's middle; any other side takes
  // the next free row. Walking from the last games back keeps the lines from crossing.
  const sideY = new Map<string, [number, number]>();
  const mid = new Map<string, number>();
  let rows = 0;
  const place = (g: DiagramGame): number => {
    const known = mid.get(g.key);
    if (known !== undefined) return known;
    const y = (s: DiagramSide) => (s.from && byKey.has(s.from) ? place(byKey.get(s.from)!) : TOP + rows++ * ROW);
    // The if-needed final is just the first final's line carried on, dashed
    const prior = g.ifNecessary ? (g.home.from ?? g.away.from) : null;
    if (prior && byKey.has(prior)) {
      const m = place(byKey.get(prior)!);
      mid.set(g.key, m);
      return m;
    }
    const leaves = [g.home, g.away].filter((s) => !(s.from && byKey.has(s.from))).length;
    const pair: [number, number] = [y(g.home), y(g.away)];
    if (Math.abs(pair[1] - pair[0]) < ROW) pair[1] = pair[0] + ROW; // two sides from one row keep their own lines
    if (leaves) rows += GAP; // room for the date under a game before the next one's names
    sideY.set(g.key, pair);
    const m = (pair[0] + pair[1]) / 2;
    mid.set(g.key, m);
    return m;
  };
  // The main tree first (the game most others lead into), side games like third place underneath
  const size = (g: DiagramGame): number =>
    1 + [g.home.from, g.away.from].reduce((n, f) => n + (f && byKey.has(f) && f !== g.key ? size(byKey.get(f)!) : 0), 0);
  const roots = games.filter((g) => !fed.has(g.key));
  for (const g of [...roots].sort((a, b) => size(b) - size(a))) place(g);

  const width = (finalCol + Math.max(1, maxRound("final"))) * COL + 40;
  const height = TOP + rows * ROW + 24;
  const x0 = (g: DiagramGame) => 8 + col(g) * COL;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="text-neutral-900 dark:text-neutral-100"
      role="img"
      aria-label="Bracket"
    >
      {games.map((g) => {
        const x = x0(g);
        const end = x + LINE;
        const m = mid.get(g.key)!;
        const pair = sideY.get(g.key);
        if (!pair) {
          const from = byKey.get((g.home.from ?? g.away.from)!);
          const prior = from ? x0(from) + LINE : null;
          // If-needed final: a dashed line on from the first final, its time underneath
          return (
            <g key={g.key}>
              {prior !== null && prior < x && <line x1={prior} y1={m} x2={x} y2={m} stroke="currentColor" strokeWidth={2} />}
              <line x1={x} y1={m} x2={end} y2={m} stroke="currentColor" strokeWidth={2} strokeDasharray="6 5" />
              <text x={x + 4} y={m + 16} fontSize={11} fill="currentColor" opacity={0.6}>
                {g.number} · If needed{g.when ? ` · ${g.when}` : ""}
              </text>
            </g>
          );
        }
        return (
          <g key={g.key}>
            {(["home", "away"] as const).map((s, i) => {
              const side = g[s];
              const y = pair[i];
              const from = side.from ? byKey.get(side.from) : undefined;
              const fromEnd = from ? x0(from) + LINE : null;
              return (
                <g key={s}>
                  {/* the earlier game's winner line runs into this one */}
                  {fromEnd !== null && fromEnd < x && <line x1={fromEnd} y1={y} x2={x} y2={y} stroke="currentColor" strokeWidth={2} />}
                  <line x1={x} y1={y} x2={end} y2={y} stroke="currentColor" strokeWidth={2} />
                  <text
                    x={x + 4}
                    y={y - 6}
                    fontSize={13}
                    fontWeight={side.won || side.champion ? 700 : 400}
                    fill="currentColor"
                    className={side.champion ? "fill-emerald-600 dark:fill-emerald-400" : undefined}
                    textDecoration={side.lost ? "line-through" : undefined}
                    opacity={side.pending || side.lost ? 0.55 : 1}
                  >
                    {cut(side.label)}
                  </text>
                  {side.score !== null && (
                    <text x={end - 4} y={y - 6} fontSize={13} fontWeight={side.won ? 700 : 400} fill="currentColor" textAnchor="end">
                      {side.score}
                    </text>
                  )}
                </g>
              );
            })}
            <line x1={end} y1={pair[0]} x2={end} y2={pair[1]} stroke="currentColor" strokeWidth={2} />
            <text x={end + 5} y={m - 5} fontSize={11} fill="currentColor" opacity={0.6}>
              {g.number}
            </text>
            {g.when && (
              <text x={x + 4} y={pair[1] + 14} fontSize={11} fill="currentColor" opacity={0.6}>
                {g.when}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
