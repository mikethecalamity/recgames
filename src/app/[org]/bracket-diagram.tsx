/** One side of a game: who (a team, or what it waits on) and their sets once it's played. */
export interface DiagramSide {
  label: string;
  /** The team's page */
  href?: string;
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
  /** The if-needed final, greyed until it's on */
  waiting: boolean;
  when: string | null;
  /** "RP Court 1" */
  court: string | null;
  home: DiagramSide;
  away: DiagramSide;
}

const ROW = 36; // one team's slot
const GAP = 0.6; // extra rows after a game with new teams, so its card clears the next one
const COL = 230; // one round
const CARD = 190; // a game card's width
const H = 24; // a team row's height in the card
const HEAD = 18; // the card's court and time bar
const TOP = 36;
const MAX_CHARS = 21;

const cut = (s: string) => (s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS - 1)}…` : s);

/**
 * A bracket of game cards like LeagueLobster's: each card has a court-and-time bar and the two teams with their
 * scores; lines join a game to the one its winner plays next. Winners' side on top, losers' side below, the final to
 * the right; the if-needed final is dashed and grey until it's needed. The winner's score box is green, the loser
 * greyed and struck through, and the bracket's winner gold all the way through.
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
    // The if-needed final sits level with the first final, both its teams coming from it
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
  const x0 = (g: DiagramGame) => 20 + col(g) * COL;
  const rowY = (g: DiagramGame, i: 0 | 1) => mid.get(g.key)! - H + i * H; // top of a team row

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="text-neutral-900 dark:text-neutral-100"
      role="img"
      aria-label="Bracket"
    >
      {/* lines first, so cards sit on top of them */}
      {games.flatMap((g) =>
        (["home", "away"] as const).flatMap((s, i) => {
          const from = g[s].from ? byKey.get(g[s].from!) : undefined;
          if (!from || (g.ifNecessary && i === 1)) return [];
          const x1 = x0(from) + CARD;
          const y1 = mid.get(from.key)!;
          const x2 = x0(g);
          const y2 = g.ifNecessary ? mid.get(g.key)! : rowY(g, i as 0 | 1) + H / 2;
          const bend = x2 - 16;
          const gold = g[s].champion;
          return [
            <path
              key={`${g.key}-${s}`}
              d={`M${x1} ${y1} H${bend} V${y2} H${x2}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              opacity={gold ? 1 : 0.5}
              className={gold ? "stroke-amber-400" : undefined}
            />,
          ];
        }),
      )}
      {games.map((g) => {
        const x = x0(g);
        const top = rowY(g, 0);
        // The if-needed game drops the court to fit "If needed"; anything longer than the bar is cut
        const parts = g.waiting ? ["If needed", g.when] : [g.court, g.when];
        const full = parts.filter(Boolean).join(" · ") || "Time to be set";
        const head = full.length > 34 ? `${full.slice(0, 33)}…` : full;
        return (
          <g key={g.key} opacity={g.waiting ? 0.45 : undefined}>
            <text x={x - 6} y={mid.get(g.key)! + 4} fontSize={11} fill="currentColor" opacity={0.5} textAnchor="end">
              {g.number}
            </text>
            <rect x={x} y={top - HEAD} width={CARD} height={HEAD + 2 * H} rx={8} className="fill-neutral-100 dark:fill-neutral-800" />
            <rect
              x={x}
              y={top - HEAD}
              width={CARD}
              height={HEAD + 2 * H}
              rx={8}
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.25}
              strokeDasharray={g.waiting ? "5 4" : undefined}
            />
            <path
              d={`M${x} ${top} V${top - HEAD + 8} a8 8 0 0 1 8 -8 H${x + CARD - 8} a8 8 0 0 1 8 8 V${top} Z`}
              className="fill-neutral-700 dark:fill-neutral-600"
            />
            <text x={x + CARD / 2} y={top - 5} fontSize={10.5} fill="#fff" textAnchor="middle">
              {head}
            </text>
            {(["home", "away"] as const).map((s, i) => {
              const side = g[s];
              const y = top + i * H;
              return (
                <g key={s}>
                  {side.champion && (
                    <rect x={x} y={y} width={CARD} height={H} className="fill-amber-300 dark:fill-amber-500" rx={i ? 8 : 0} />
                  )}
                  {i === 1 && <line x1={x} y1={y} x2={x + CARD} y2={y} stroke="currentColor" strokeOpacity={0.15} />}
                  <a href={side.href}>
                    <text
                      x={x + 7}
                      y={y + 16}
                      fontSize={12.5}
                      fontWeight={side.won ? 600 : 400}
                      fill="currentColor"
                      textDecoration={side.lost ? "line-through" : undefined}
                      opacity={side.pending || side.lost ? 0.5 : 1}
                      className={side.champion ? "fill-neutral-900" : undefined}
                    >
                      {cut(side.label)}
                    </text>
                  </a>
                  {side.score !== null && (
                    <>
                      <rect
                        x={x + CARD - 30}
                        y={y}
                        width={30}
                        height={H}
                        className={side.won ? "fill-emerald-600" : "fill-neutral-200 dark:fill-neutral-700"}
                      />
                      <text
                        x={x + CARD - 15}
                        y={y + 16}
                        fontSize={12.5}
                        fontWeight={600}
                        textAnchor="middle"
                        fill={side.won ? "#fff" : "currentColor"}
                      >
                        {side.score}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
