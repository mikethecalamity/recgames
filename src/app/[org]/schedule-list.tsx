import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { mondayOf } from "@/lib/games/dates";
import { byesOf, cardsInRow, currentWeek, isDone, scheduleWeeks } from "@/lib/games/schedule-weeks";
import { ScheduleTools } from "./schedule-tools";

/** The public schedule, drawn from plain props (no database here). */

export interface ListSide {
  name: string;
  href?: string;
  color?: string | null;
  /** "Ashley", under the name */
  captain?: string;
}
export interface ListGame {
  id: string;
  /** The match's own page */
  href: string;
  status: "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";
  /** "6:30 PM"; null when the date isn't set either */
  time: string | null;
  where: string | null;
  /** "Gold · Semifinal" */
  label: string | null;
  ifNeeded?: boolean;
  home: ListSide;
  away: ListSide;
  /** Sets won, or the points in a single-score sport */
  score: [number, number] | null;
  winner: "home" | "away" | null;
  sets: [number, number][];
  refName?: string;
  /** "Not right?" and the admin's score button */
  actions?: ReactNode;
}
export interface ListNight {
  id: string;
  date: string;
  blackout: boolean;
  note: string | null;
  playoffs: boolean;
  /** Ids of the teams with a game */
  playing: string[];
  games: ListGame[];
}

const WORD = { forfeit: "Forfeit", postponed: "Postponed", cancelled: "Cancelled" } as const;
/** Hidden while "Hide completed games" is on */
const DONE = "group-data-[hide-done]/sched:hidden";
const pill = "rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide";
const amber = "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300";

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
const long = (date: string) => format(date, { weekday: "long", month: "long", day: "numeric" });
const short = (date: string) => format(date, { month: "short", day: "numeric" });

function Team({ side, result, end }: { side: ListSide; result: "won" | "lost" | null; end?: boolean }) {
  return (
    <span className={`flex min-w-0 flex-col items-center ${end ? "justify-self-end" : "justify-self-start"}`}>
      <span
        className={`line-clamp-3 max-w-full break-words leading-tight ${end ? "text-right" : "text-left"} ${
          result === "lost" ? "font-medium text-neutral-500 dark:text-neutral-400" : result === "won" ? "font-extrabold" : "font-semibold"
        }`}
      >
        {side.href ? (
          <Link href={side.href} title={side.name} className="hover:underline">
            {side.name}
          </Link>
        ) : (
          <span className="text-neutral-500 dark:text-neutral-400">{side.name}</span>
        )}
        {result === "won" && <span className="sr-only"> (won)</span>}
      </span>
      {side.captain && (
        <span className="max-w-full break-words text-center text-xs text-neutral-500 dark:text-neutral-400">({side.captain})</span>
      )}
    </span>
  );
}

/** A team's colour down its side of the card */
const Stripe = ({ color, className }: { color?: string | null; className: string }) => (
  <span
    aria-hidden
    className={`absolute inset-y-3 w-1 ${className} ${color ? "" : "bg-neutral-200 dark:bg-neutral-700"}`}
    style={color ? ({ backgroundColor: color } satisfies CSSProperties) : undefined}
  />
);

function Game({ game, done, span }: { game: ListGame; done: boolean; span: string }) {
  const { home, away, score, winner, status } = game;
  const result = (s: "home" | "away") => (winner ? (winner === s ? "won" : "lost") : null);
  const digit = (s: "home" | "away") => (result(s) === "lost" ? "text-neutral-400 dark:text-neutral-500" : "");
  const off = status === "cancelled" || status === "postponed";
  // A bracket's second final already says it in its round name
  const ifNeeded = game.ifNeeded && !game.label?.includes("(if needed)");
  const meta = [game.time, game.where].filter(Boolean).join(" · ");
  return (
    <li
      className={`relative flex flex-col gap-1.5 rounded-xl border border-neutral-200 bg-white px-4 py-3 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:shadow-none ${span} ${done ? DONE : ""}`}
    >
      <Stripe color={home.color} className="left-0 rounded-r-full" />
      <Stripe color={away.color} className="right-0 rounded-l-full" />
      {(game.label || ifNeeded || status in WORD) && (
        <p className="flex flex-wrap items-center justify-center gap-1.5 text-center">
          {game.label && (
            <span className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">{game.label}</span>
          )}
          {ifNeeded && <span className={`${pill} bg-neutral-100 dark:bg-neutral-800`}>If needed</span>}
          {status in WORD && <span className={`${pill} ${amber}`}>{WORD[status as keyof typeof WORD]}</span>}
        </p>
      )}
      {meta && <p className="text-center text-xs font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{meta}</p>}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <Team side={home} result={result("home")} />
        <Link
          href={game.href}
          aria-label={`Match details: ${home.name} vs ${away.name}`}
          className="rounded-lg p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
        >
          {score ? (
            <span className="flex items-center gap-1.5 text-3xl font-black tabular-nums leading-none">
              <span className={digit("home")}>{score[0]}</span>
              <span className="text-lg font-bold text-emerald-600 dark:text-emerald-500">–</span>
              <span className={digit("away")}>{score[1]}</span>
            </span>
          ) : (
            <span
              className={`rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-bold uppercase text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400 ${off ? "line-through" : ""}`}
            >
              vs
            </span>
          )}
        </Link>
        <Team side={away} result={result("away")} end />
      </div>
      {game.sets.length > 0 && (
        <p className="flex flex-wrap justify-center gap-1.5 text-xs tabular-nums text-neutral-600 dark:text-neutral-300">
          {game.sets.map(([h, a], i) => (
            <span key={i} className="rounded-md bg-neutral-100 px-1.5 py-0.5 dark:bg-neutral-800">
              {h}–{a}
            </span>
          ))}
        </p>
      )}
      {game.refName && <p className="text-center text-xs text-neutral-500">Ref: {game.refName}</p>}
      {game.actions && <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 empty:hidden">{game.actions}</div>}
    </li>
  );
}

/**
 * Cards in even rows that fill the column, so none sits alone (cardsInRow). Three across needs a wide column. Where only two
 * fit, an odd number goes three across a little sooner, or one under the other. Six columns, so a row of two or three fills it.
 */
function Games({ games, date, today }: { games: ListGame[]; date: string | null; today: string }) {
  const odd = games.length % 2 === 1 && games.length > 1;
  const span = (i: number) =>
    cardsInRow(games.length, i) === 3
      ? odd
        ? "@2xl:col-span-6 @min-[52rem]:col-span-2"
        : "@2xl:col-span-3 @5xl:col-span-2"
      : odd
        ? "@2xl:col-span-6 @min-[52rem]:col-span-3"
        : "@2xl:col-span-3";
  return (
    <ul className="grid gap-2 has-[[data-editing]]:items-start @2xl:grid-cols-6">
      {games.map((g, i) => (
        <Game key={g.id} game={g} done={isDone(g.status, date, today)} span={span(i)} />
      ))}
    </ul>
  );
}

/** A week's (or the playoffs') heading; it stays at the top while its games scroll under it */
function Header({ tile, tone, title, sub, badges }: { tile: ReactNode; tone: string; title: string; sub?: string; badges?: ReactNode }) {
  return (
    <header className="sticky top-0 z-10 flex items-center gap-3 border-b-2 border-emerald-600/50 bg-background py-2">
      <span aria-hidden className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-lg leading-none ${tone}`}>
        {tile}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 tabIndex={-1} className="text-xl font-extrabold tracking-tight outline-none">
            {title}
          </h3>
          {badges}
        </div>
        {sub && <p className="text-base font-bold text-emerald-700 dark:text-emerald-400">{sub}</p>}
      </div>
    </header>
  );
}

const TONE = {
  now: "bg-emerald-600 text-white",
  ahead: "border-2 border-emerald-600 text-emerald-700 dark:text-emerald-400",
  past: "border-2 border-neutral-300 text-neutral-500 dark:border-neutral-700 dark:text-neutral-400",
};

export function ScheduleList({
  nights,
  undated,
  today,
  teams,
}: {
  /** In date order, without nights that have neither games nor a blackout */
  nights: ListNight[];
  /** Playoff games without a date yet */
  undated: ListGame[];
  today: string;
  /** Everyone in the season, for each week's byes */
  teams: { id: string; name: string; href: string }[];
}) {
  const weeks = scheduleWeeks(nights);
  const now = currentWeek(weeks, today);
  const nightDone = (n: ListNight) =>
    n.blackout || !n.games.length ? n.date < today : n.games.every((g) => isDone(g.status, n.date, today));
  const games = [
    ...nights.flatMap((n) => (n.blackout ? [] : n.games.map((g) => isDone(g.status, n.date, today)))),
    ...undated.map((g) => isDone(g.status, null, today)),
  ];
  return (
    <ScheduleTools canHide={games.includes(true) && games.includes(false)} jumpTo={now > 0 ? `week-${weeks[now].monday}` : null}>
      {weeks.map((w, i) => {
        const [first, last] = [w.nights[0], w.nights[w.nights.length - 1]];
        const thisWeek = w.monday === mondayOf(today);
        const past = w.nights.every((n) => n.date < today) && !thisWeek;
        const off = w.nights.every((n) => n.blackout);
        const byes = byesOf(w.nights, teams);
        return (
          <section
            key={w.monday}
            id={`week-${w.monday}`}
            data-week
            className={`scroll-mt-2 space-y-2 ${w.nights.every(nightDone) ? DONE : ""}`}
          >
            <Header
              tone={TONE[thisWeek ? "now" : past || off ? "past" : "ahead"]}
              tile={
                <>
                  <span className="text-[10px] font-bold uppercase tracking-wider">{format(first.date, { month: "short" })}</span>
                  <span className="text-xl font-black tabular-nums">{format(first.date, { day: "numeric" })}</span>
                </>
              }
              title={w.number ? `Week ${w.number}` : "Week off"}
              sub={first === last ? long(first.date) : `${short(first.date)} – ${short(last.date)}`}
              badges={
                <>
                  {thisWeek && <span className={`${pill} bg-emerald-600 text-white`}>This week</span>}
                  {i === now && !thisWeek && (
                    <span className={`${pill} bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300`}>Up next</span>
                  )}
                  {w.nights.some((n) => n.playoffs) && <span className={`${pill} ${amber}`}>Playoffs</span>}
                  {off && (
                    <span className={`${pill} bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300`}>No games</span>
                  )}
                </>
              }
            />
            {w.nights.map((n) => (
              <div key={n.id} className={`space-y-2 ${nightDone(n) ? DONE : ""}`}>
                {first !== last && <h4 className="pt-1 text-sm font-bold uppercase tracking-wide">{long(n.date)}</h4>}
                {n.blackout ? (
                  <p className="rounded-xl border border-dashed border-neutral-300 p-3 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
                    No games{n.note ? `: ${n.note}` : ""}
                  </p>
                ) : (
                  <Games games={n.games} date={n.date} today={today} />
                )}
              </div>
            ))}
            {byes.length > 0 && (
              <p className="text-center text-sm text-neutral-500 dark:text-neutral-400">
                <span className="font-semibold">Bye:</span>{" "}
                {byes.map((t, j) => (
                  <Fragment key={t.id}>
                    {j > 0 && ", "}
                    <Link href={t.href} className="hover:underline">
                      {t.name}
                    </Link>
                  </Fragment>
                ))}
              </p>
            )}
          </section>
        );
      })}
      {undated.length > 0 && (
        <section className={`space-y-2 ${undated.every((g) => isDone(g.status, null, today)) ? DONE : ""}`}>
          <Header tone={TONE.past} tile={<span className="text-2xl font-black">?</span>} title="Playoffs" sub="Dates to be set" />
          <Games games={undated} date={null} today={today} />
        </section>
      )}
    </ScheduleTools>
  );
}
