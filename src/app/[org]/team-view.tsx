import Link from "next/link";
import { publicSeasonPath } from "@/app/paths";
import { Watermark } from "@/components/logo";
import { linkOrigin } from "@/lib/site-url";
import { logoPathFor } from "@/lib/sponsors";
import { createClient } from "@/lib/supabase/server";
import { loadTeam, type TeamGame } from "@/lib/team-load";
import { notFound } from "next/navigation";
import { AddToCalendar } from "./add-to-calendar";

const ORDINAL: Record<string, string> = { one: "st", two: "nd", few: "rd", other: "th" };
const ordinal = (n: number) => `${n}${ORDINAL[new Intl.PluralRules("en-US", { type: "ordinal" }).select(n)]}`;
const STATUS: Partial<Record<TeamGame["status"], string>> = { forfeit: "Forfeit", postponed: "Postponed", cancelled: "Cancelled" };

/** A team's public page. Read with the session client, so private seasons are a 404 for everyone but their admins. */
export async function TeamView({ seasonId, teamId }: { seasonId: string; teamId: string }) {
  const data = await loadTeam(await createClient(), teamId);
  if (!data || data.season.id !== seasonId) notFound();
  const { org, league, season, team, standing, games, roster } = data;
  const tz = league.timezone;
  const seasonPath = publicSeasonPath(org.slug, league, season.slug);
  const origin = await linkOrigin();
  const feed = `${origin}/api/calendar/${team.id}.ics`;

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const next = games.find((g) => g.date && g.date >= today && g.status === "scheduled");
  const when = (g: TeamGame) => {
    const date = g.date
      ? new Date(`${g.date}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
      : "Date to be set";
    const time = g.startsAt
      ? new Date(g.startsAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })
      : g.id
        ? "Time to be set"
        : null;
    return [date, time].filter(Boolean).join(" · ");
  };
  const game = (g: TeamGame) => (
    <>
      {g.label && <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">{g.label}</p>}
      <p className="text-xs text-neutral-500">
        {when(g)}
        {g.place && (
          <>
            {" · "}
            {g.address ? (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(g.address)}`}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700 underline dark:text-emerald-400"
              >
                {g.place}
              </a>
            ) : (
              g.place
            )}
          </>
        )}
      </p>
      <p className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 break-words">
          <span className="text-neutral-500">vs</span>{" "}
          {g.opponentId ? (
            <Link href={`${seasonPath}/teams/${g.opponentId}`} className="hover:underline">
              {g.opponent}
            </Link>
          ) : (
            g.opponent
          )}
        </span>
        {g.result && (
          <Link href={`/${org.slug}/games/${g.id}`} className="shrink-0 font-semibold tabular-nums hover:underline">
            {g.result} {g.score}
          </Link>
        )}
      </p>
      {(STATUS[g.status] || g.sets) && <p className="text-xs text-neutral-500">{[STATUS[g.status], g.sets].filter(Boolean).join(" · ")}</p>}
      {g.ref && <p className="text-xs text-neutral-500">Ref: {g.ref}</p>}
    </>
  );
  const box = "rounded-xl border border-neutral-200 dark:border-neutral-800";

  return (
    <>
      <Watermark path={logoPathFor(org, league, season)} />
      <header>
        <Link href={seasonPath} className="text-sm text-neutral-500 hover:underline">
          ← {season.name}
        </Link>
        <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight">
          <span
            aria-hidden
            className="h-4 w-4 shrink-0 rounded-full bg-neutral-300 dark:bg-neutral-600"
            style={team.color ? { backgroundColor: team.color } : undefined}
          />
          <span className="min-w-0 break-words">{team.name}</span>
        </h1>
        <p className="text-sm text-neutral-500">
          {[
            standing?.played
              ? `${[standing.wins, standing.losses, ...(standing.ties ? [standing.ties] : [])].join("–")} · ${ordinal(standing.rank)} of ${data.teamsRanked}${data.division ? ` in ${data.division}` : ""}`
              : "No games played yet",
            data.streak,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </header>

      {data.isPrivate ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          This season is private, so only admins see this page. Make it public and everyone can, with an &ldquo;Add to calendar&rdquo;
          button here.
        </p>
      ) : (
        <AddToCalendar team={team.name} feed={feed} />
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Roster</h2>
        <ul className={`space-y-0.5 p-3 text-sm ${box}`}>
          {roster.map((p, i) => (
            <li key={i}>
              {p.name}
              {p.captain && <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">Captain</span>}
            </li>
          ))}
          {roster.length === 0 && <li className="text-neutral-500">No players yet</li>}
        </ul>
      </section>

      {next && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Next game</h2>
          <div className="space-y-0.5 rounded-xl border border-emerald-500 p-3">{game(next)}</div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Schedule</h2>
        {games.length === 0 ? (
          <p className="text-neutral-500">The schedule isn&apos;t out yet.</p>
        ) : (
          <ul className={`divide-y divide-neutral-200 dark:divide-neutral-800 ${box}`}>
            {games.map((g, i) => (
              <li key={g.id ?? i} className="space-y-0.5 p-3">
                {game(g)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
