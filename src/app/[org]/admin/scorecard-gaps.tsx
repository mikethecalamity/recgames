import Link from "next/link";
import { Suspense } from "react";
import { contactGap } from "@/lib/games/refs";
import { effectiveEntry } from "@/lib/games/scorecard";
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

async function load({ supabase, org, leagueId, seasonId }: Props) {
  let query = supabase
    .from("seasons")
    .select("id, leagues!inner(id, org_id, score_entry)")
    .eq("leagues.org_id", org.id)
    .is("archived_at", null);
  if (leagueId) query = query.eq("league_id", leagueId);
  if (seasonId) query = query.eq("id", seasonId);
  const seasons = await query.returns<{ id: string; leagues: { id: string; score_entry: unknown } }[]>();
  if (seasons.error) throw new Error(seasons.error.message);
  if (!seasons.data.length) return [];
  const events = await supabase
    .from("events")
    .select("*")
    .in(
      "season_id",
      seasons.data.map((s) => s.id),
    )
    .returns<{ id: string; season_id: string; score_entry?: unknown }[]>();
  if (events.error) throw new Error(events.error.message);
  const rows = events.data.map((e) => {
    const league = seasons.data.find((s) => s.id === e.season_id)!.leagues;
    return { ...e, leagueId: league.id, entry: effectiveEntry(league.score_entry, e.score_entry) };
  });
  const refEvents = rows.filter((e) => e.entry.includes("refs"));
  const captainSeasons = rows.filter((e) => e.entry.includes("captains") || e.entry.includes("players")).map((e) => e.season_id);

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
    everyRow<{ player_id: string; players: Person | null }>((from, to) =>
      supabase
        .from("team_players")
        .select("player_id, players(first_name, last_name, player_contacts(email, phone))")
        .in("season_id", captainSeasons)
        .eq("is_captain", true)
        .order("season_id")
        .order("player_id")
        .range(from, to),
    ),
    textingStatus(),
  ]);
  const off = new Set(inactive.map((x) => `${x.league_id}|${x.official_id}`));
  const active = refs.filter((r) => !off.has(`${refEvents.find((e) => e.id === r.event_id)!.leagueId}|${r.official_id}`));

  const gaps = (role: string, people: { id: string; person: Person | null }[]) =>
    [...new Map(people.map((p) => [p.id, p.person]))]
      .flatMap(([id, p]) => {
        if (!p) return [];
        const name = `${p.first_name} ${p.last_name}`.trim();
        const gap = contactGap(name, p.player_contacts ?? { email: null, phone: null }, texting.ready, org.contact_rule);
        return gap ? [{ key: `${role}-${id}`, id, role, ...gap }] : [];
      })
      .sort((a, b) => Number(a.soft) - Number(b.soft) || a.text.localeCompare(b.text));
  return [
    ...gaps(
      "Ref",
      active.map((r) => ({ id: r.officials.player_id, person: r.officials.players })),
    ),
    ...gaps(
      "Captain",
      captains.map((c) => ({ id: c.player_id, person: c.players })),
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
  return (
    <ul className="space-y-1 text-sm text-amber-700 dark:text-amber-400">
      {!gaps && <li>Couldn&apos;t check who&apos;s missing scorecard contact info</li>}
      {gaps?.map((g) => (
        <li key={g.key} className={g.soft ? "text-neutral-500 dark:text-neutral-400" : undefined}>
          {g.soft ? "" : "⚠ "}
          {g.role}: {g.text}.{" "}
          <Link href={`/${props.org.slug}/admin/players/${g.id}`} className="underline">
            Add it
          </Link>
        </li>
      ))}
    </ul>
  );
}
