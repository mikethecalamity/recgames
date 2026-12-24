import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense, type CSSProperties } from "react";
import { publicSeasonPath } from "@/app/paths";
import { Watermark } from "@/components/logo";
import { periodLabels, periodScores } from "@/lib/games/periods";
import { setRulesFor } from "@/lib/games/scorecard";
import { sportOf } from "@/lib/games/sports";
import { loadMatch } from "@/lib/match-load";
import { loadOrg } from "@/lib/org-load";
import { formatOf, scoreOf, type MatchRow } from "@/lib/scores";
import { logoPathFor } from "@/lib/sponsors";
import { createClient } from "@/lib/supabase/server";
import { disputableSeason, GameDispute } from "../../game-dispute";
import { ScoreButton } from "../../score-button";
import { canScore } from "../../season-schedule";
import { PeriodEditor } from "./period-editor";

/** The match, read with the session client: a private season's is a 404 for everyone but its admins. */
const load = cache(async (orgSlug: string, id: string) => {
  const { org } = await loadOrg(orgSlug);
  const data = await loadMatch(await createClient(), id);
  return data && data.org.id === org.id ? data : notFound();
});

export async function generateMetadata({ params }: PageProps<"/[org]/games/[game]">): Promise<Metadata> {
  const { org, game } = await params;
  const { home, away, season } = await load(org, game);
  return { title: `${home.name} vs ${away.name} · ${season.name}` };
}

export default function MatchPage({ params }: PageProps<"/[org]/games/[game]">) {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Match params={params} />
      </Suspense>
    </main>
  );
}

const WORD = { scheduled: null, final: "Final", forfeit: "Forfeit", postponed: "Postponed", cancelled: "Cancelled" } as const;

async function Match({ params }: { params: PageProps<"/[org]/games/[game]">["params"] }) {
  const { org: orgSlug, game } = await params;
  const { org, league, season, match, home, away, label, quiet, date, place, address, ref, second } = await load(orgSlug, game);
  const [disputable, scoring] = await Promise.all([disputableSeason(season.id), canScore(await createClient(), league, season.id)]);
  const seasonPath = publicSeasonPath(org.slug, league, season.slug);
  const sport = sportOf(league.sport);
  const format = formatOf(league.sport, match);
  const saved = scoreOf(match as unknown as MatchRow);
  const played = match.status === "final" || match.status === "forfeit";
  const single = sport.scoring !== "sets";
  const final = match.status === "final" ? saved.sets[0] : undefined;
  const score = !played ? null : single && final ? [final.home, final.away] : [match.home_sets, match.away_sets];
  // The parts of the match: its sets, or the quarters or innings of a single-score game
  const periods = single && league.period_scores ? periodScores(match.periods, final) : null;
  const parts = match.status !== "final" ? [] : single ? (periods ?? []) : saved.sets;
  const heads = single ? periodLabels(sport.period!, parts.length) : parts.map((_, i) => String(i + 1));
  const canEnter = scoring && !!home.id && !!away.id && second !== "no";
  // A bracket's second final waits as "postponed" until it's needed
  const word = second === "no" ? "Not needed" : second === "maybe" ? "If needed" : WORD[match.status];

  const when = [
    date
      ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })
      : "Date to be set",
    match.starts_at &&
      new Date(match.starts_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: league.timezone }),
  ].filter(Boolean);
  const sides = [
    { ...home, key: "home" as const, won: !!home.id && match.winner_team_id === home.id },
    { ...away, key: "away" as const, won: !!away.id && match.winner_team_id === away.id },
  ];
  const lost = (s: (typeof sides)[number]) => played && !!match.winner_team_id && !s.won;
  const name = (s: (typeof sides)[number]) =>
    s.id ? (
      <Link href={`${seasonPath}/teams/${s.id}`} className="hover:underline">
        {s.name}
      </Link>
    ) : (
      <span className="text-neutral-500">{s.name}</span>
    );
  const division = (s: (typeof sides)[number]) =>
    s.division && <span className="block text-sm font-medium tracking-normal text-neutral-500 dark:text-neutral-400">{s.division}</span>;
  const stripe = (color: string | null, className: string) => (
    <span
      aria-hidden
      className={`absolute inset-y-0 mb-0 w-1.5 ${className} ${color ? "" : "bg-neutral-200 dark:bg-neutral-700"}`}
      style={color ? ({ backgroundColor: color } satisfies CSSProperties) : undefined}
    />
  );
  const box = "rounded-xl border border-neutral-200 dark:border-neutral-800";

  return (
    <>
      <Watermark path={logoPathFor(org, league, season)} />
      <Link href={seasonPath} className="text-sm text-neutral-500 hover:underline">
        ← {season.name}
      </Link>
      <section className={`relative space-y-4 overflow-hidden px-5 py-6 text-center shadow-sm dark:bg-neutral-900 dark:shadow-none ${box}`}>
        {stripe(home.color, "left-0")}
        {stripe(away.color, "right-0")}
        <div className="space-y-1">
          {label && (
            <p
              className={`text-xs font-bold uppercase tracking-wide ${quiet ? "text-neutral-500 dark:text-neutral-400" : "text-amber-700 dark:text-amber-400"}`}
            >
              {label}
            </p>
          )}
          <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">{when.join(" · ")}</p>
          {place && (
            <p className="text-sm text-neutral-500">
              {address ? (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-700 underline dark:text-emerald-400"
                >
                  {place}
                </a>
              ) : (
                place
              )}
            </p>
          )}
        </div>
        <h1 className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-lg font-extrabold leading-tight tracking-tight sm:text-2xl">
          <span className={`break-words ${lost(sides[0]) ? "text-neutral-500 dark:text-neutral-400" : ""}`}>
            {name(sides[0])}
            {division(sides[0])}
          </span>
          {score ? (
            <span className="flex items-center gap-1.5 text-4xl font-black tabular-nums leading-none sm:text-6xl">
              <span className={lost(sides[0]) ? "text-neutral-400 dark:text-neutral-500" : ""}>{score[0]}</span>
              <span className="text-2xl text-emerald-600 dark:text-emerald-500">–</span>
              <span className={lost(sides[1]) ? "text-neutral-400 dark:text-neutral-500" : ""}>{score[1]}</span>
            </span>
          ) : (
            <span className="rounded-full bg-neutral-100 px-3 py-1.5 text-sm uppercase text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
              vs
            </span>
          )}
          <span className={`break-words ${lost(sides[1]) ? "text-neutral-500 dark:text-neutral-400" : ""}`}>
            {name(sides[1])}
            {division(sides[1])}
          </span>
        </h1>
        {word && <p className="text-xs font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">{word}</p>}
        {ref && <p className="text-sm text-neutral-500">Ref: {ref}</p>}
        {(canEnter || (disputable && played)) && (
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            {disputable && <GameDispute game={match} home={home.name} away={away.name} sport={league.sport} />}
            {canEnter && (
              <ScoreButton
                // A score changed elsewhere starts the box over
                key={JSON.stringify([match.status, match.winner_team_id, saved.sets, match.result_status, match.exhibition])}
                exhibition={match.bracket_key ? undefined : !!match.exhibition}
                scored={match.status !== "scheduled"}
                leagueId={league.id}
                matchId={match.id}
                when=""
                home={home.name}
                away={away.name}
                format={format}
                rules={setRulesFor(sport.key, format)}
                setWord={sport.set.toLowerCase()}
                saved={saved}
                result={match.result_status}
              />
            )}
          </div>
        )}
      </section>

      {parts.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{single ? `By ${sport.period!.word.toLowerCase()}` : `${sport.set}s`}</h2>
          <div className={`overflow-x-auto ${box}`}>
            <table className="w-full text-center tabular-nums">
              <thead className="text-xs text-neutral-500">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium">
                    Team
                  </th>
                  {heads.map((h, i) => (
                    <th key={i} scope="col" className="px-2 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2 font-medium">
                    {single ? "Final" : `${sport.set}s`}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 border-t border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
                {sides.map((s, i) => (
                  <tr key={s.key}>
                    <th scope="row" className="min-w-28 px-3 py-3 text-left font-semibold">
                      {s.name}
                    </th>
                    {parts.map((p, n) => {
                      const other = s.key === "home" ? p.away : p.home;
                      return (
                        <td
                          key={n}
                          className={`px-2 py-3 ${p[s.key] > other ? "font-extrabold" : "text-neutral-500 dark:text-neutral-400"}`}
                        >
                          {p[s.key]}
                        </td>
                      );
                    })}
                    <td className={`px-3 py-3 text-lg font-black ${lost(s) ? "text-neutral-400 dark:text-neutral-500" : ""}`}>
                      {score![i]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {canEnter && league.period_scores && single && final && (
        <PeriodEditor
          key={JSON.stringify([final, periods])}
          leagueId={league.id}
          matchId={match.id}
          home={home.name}
          away={away.name}
          final={final}
          period={sport.period!}
          saved={periods}
        />
      )}

      {(home.id || away.id) && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Rosters</h2>
          <div className="grid grid-cols-2 gap-3">
            {sides.map((s) => (
              <div key={s.key} className={`min-w-0 space-y-1 p-3 text-sm ${box}`}>
                <h3 className="break-words font-semibold">{s.name}</h3>
                <ul className="space-y-0.5">
                  {s.roster.map((p, i) => (
                    <li key={i} className="break-words">
                      {p.name}
                      {p.captain && <span className="ml-1.5 text-xs text-amber-600 dark:text-amber-400">Captain</span>}
                    </li>
                  ))}
                  {s.roster.length === 0 && <li className="text-neutral-500">No players yet</li>}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
