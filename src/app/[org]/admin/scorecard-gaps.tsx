import { Icon } from "@/components/icon";
import Link from "next/link";
import { Suspense } from "react";
import { contactGap } from "@/lib/games/refs";
import { effectiveScorecards, type SendBy } from "@/lib/games/scorecard-send";
import { everyRow } from "@/lib/paged";
import { textingStatus } from "@/lib/sms";
import type { createClient } from "@/lib/supabase/server";
import type { ContactRule } from "@/lib/types";

interface Props {
  supabase: Awaited<ReturnType<typeof createClient>>;
  org: { id: string; slug: string; contact_rule: ContactRule };
  /** Narrow to one league's or one season's page */
  leagueId?: string;
  seasonId?: string;
  /** A league admin on the organization's page: only the leagues they run */
  onlyUserId?: string;
}

interface Person {
  first_name: string;
  last_name: string;
  player_contacts: { email: string | null; phone: string | null } | null;
}

/** Refs and captains who won't get (or won't be texted) a scorecard, in seasons that aren't archived. Admins only. */
export function ScorecardGaps(props: Props) {
  return (
    <Suspense fallback={null}>
      <Gaps {...props} />
    </Suspense>
  );
}

async function load({ supabase, org, leagueId, seasonId, onlyUserId }: Props) {
  let query = supabase.from("seasons").select("id, leagues!inner(*)").eq("leagues.org_id", org.id).is("archived_at", null);
  if (leagueId) query = query.eq("league_id", leagueId);
  if (seasonId) query = query.eq("id", seasonId);
  if (onlyUserId) {
    const mine = await supabase.from("league_admins").select("league_id").eq("user_id", onlyUserId).returns<{ league_id: string }[]>();
    if (mine.error) throw new Error(mine.error.message);
    query = query.in(
      "league_id",
      mine.data.map((l) => l.league_id),
    );
  }
  const seasons = await query.returns<{ id: string; leagues: { id: string } }[]>();
  if (seasons.error) throw new Error(seasons.error.message);
  if (!seasons.data.length) return [];
  const events = await supabase
    .from("events")
    .select("*")
    .in(
      "season_id",
      seasons.data.map((s) => s.id),
    )
    .returns<{ id: string; season_id: string; scorecards_auto: boolean }[]>();
  if (events.error) throw new Error(events.error.message);
  const rows = events.data.flatMap((e) => {
    // Nothing is sent, so nothing is missing
    if (!e.scorecards_auto) return [];
    const league = seasons.data.find((s) => s.id === e.season_id)!.leagues;
    return [{ ...e, leagueId: league.id, settings: effectiveScorecards(league, e) }];
  });
  const refEvents = rows.filter((e) => e.settings.entry.includes("refs"));
  const captainSeasons = rows.filter((e) => e.settings.entry.some((r) => r === "captains" || r === "players"));

  const [refs, inactive, captains, texting] = await Promise.all([
    everyRow<{ event_id: string; official_id: string; officials: { player_id: string; players: Person | null } }>((from, to) =>
      supabase
        .from("event_officials")
        .select("event_id, official_id, officials!inner(player_id, players(first_name, last_name, player_contacts(email, phone)))")
        .in(
          "event_id",
          refEvents.map((e) => e.id),
        )
        .order("event_id")
        .order("official_id")
        .range(from, to),
    ),
    everyRow<{ league_id: string; official_id: string }>((from, to) =>
      supabase
        .from("league_officials")
        .select("league_id, official_id")
        .eq("active", false)
        .order("league_id")
        .order("official_id")
        .range(from, to),
    ),
    everyRow<{ season_id: string; player_id: string; players: Person | null }>((from, to) =>
      supabase
        .from("team_players")
        .select("season_id, player_id, players(first_name, last_name, player_contacts(email, phone))")
        .in(
          "season_id",
          captainSeasons.map((e) => e.season_id),
        )
        .eq("is_captain", true)
        .order("season_id")
        .order("player_id")
        .range(from, to),
    ),
    textingStatus(),
  ]);
  const off = new Set(inactive.map((x) => `${x.league_id}|${x.official_id}`));
  const active = refs.filter((r) => !off.has(`${refEvents.find((e) => e.id === r.event_id)!.leagueId}|${r.official_id}`));

  const gaps = (role: string, people: { id: string; person: Person | null; by: SendBy }[]) =>
    // Once each, however many seasons say the same
    [...new Map(people.map((p) => [`${p.id} ${p.by}`, p])).values()]
      .flatMap(({ id, person: p, by }) => {
        if (!p) return [];
        const name = `${p.first_name} ${p.last_name}`.trim();
        const gap = contactGap(name, p.player_contacts ?? { email: null, phone: null }, texting.ready, org.contact_rule, by);
        return gap ? [{ key: `${role}-${id}-${gap.text}`, id, role, ...gap }] : [];
      })
      .filter((g, i, all) => all.findIndex((x) => x.key === g.key) === i)
      .sort((a, b) => Number(a.soft) - Number(b.soft) || a.text.localeCompare(b.text));
  return [
    ...gaps(
      "Ref",
      active.map((r) => ({
        id: r.officials.player_id,
        person: r.officials.players,
        by: refEvents.find((e) => e.id === r.event_id)!.settings.channel,
      })),
    ),
    ...gaps(
      "Captain",
      captains.map((c) => ({
        id: c.player_id,
        person: c.players,
        by: captainSeasons.find((e) => e.season_id === c.season_id)!.settings.channel,
      })),
    ),
  ];
}

async function Gaps(props: Props) {
  // A failed read isn't "everyone can be reached"
  const gaps = await load(props).catch((e) => {
    console.error("Couldn't check scorecard contact info", e);
    return null;
  });
  if (gaps && !gaps.length) return null;
  const amber = "text-sm text-amber-700 dark:text-amber-400";
  if (gaps && gaps.length > 2)
    return (
      <details className={amber}>
        <summary className="cursor-pointer font-medium">
          <Icon name="warning" label="Warning" /> {new Set(gaps.map((g) => g.id)).size} people have contact info missing for scorecards
        </summary>
        <GapList {...{ gaps, props }} />
      </details>
    );
  return <GapList {...{ gaps, props }} />;
}

function GapList({ gaps, props }: { gaps: Awaited<ReturnType<typeof load>> | null; props: Props }) {
  return (
    <ul className="space-y-1 text-sm text-amber-700 dark:text-amber-400">
      {!gaps && <li>Couldn&apos;t check who&apos;s missing scorecard contact info</li>}
      {gaps?.map((g) => (
        <li key={g.key} className={g.soft ? "text-neutral-500 dark:text-neutral-400" : undefined}>
          {g.soft ? (
            ""
          ) : (
            <>
              <Icon name="warning" label="Warning" />{" "}
            </>
          )}
          {g.role}: {g.text}.{" "}
          <Link href={`/${props.org.slug}/admin/players/${g.id}`} className="underline">
            Add it
          </Link>
        </li>
      ))}
    </ul>
  );
}
