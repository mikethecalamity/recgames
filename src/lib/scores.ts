import "server-only";
import { publicSeasonPath } from "../app/paths";
import { byTimeThenVenue, venueLabel } from "./venue-label";
import { effectivePrivacy, shortName, type PrivacyColumns } from "./privacy";
import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { isUuid } from "./accounts";
import { logAdminAction } from "./activity";
import { requireLeagueAdmin } from "./auth";
import { leagueSender, noticeEmail, sendEmail } from "./email";
import { bracketMatch, describeSource, gameName, secondFinal, type BracketRow, type Source } from "./games/brackets";
import { scoreText, dayLabel, type LinkCard } from "./games/link-page";
import { newToken, zonedInstant } from "./games/links";
import {
  textFrom,
  channelsFor,
  linkNights,
  nightOf,
  scorecards,
  shortNight,
  type SendGame,
  type SendPeople,
  type ScorecardSettings,
  effectiveScorecards,
} from "./games/scorecard-send";
import {
  askedToCheck,
  checkScore,
  decideEntry,
  OPENS_EARLY,
  entrantRole,
  refFor,
  setRulesFor,
  type Actor,
  type EntryMatch,
  type ResultStatus,
  type Score,
  type ScoreRole,
  entryLabel,
  roleEnters,
} from "./games/scorecard";
import type { MatchFormat, SetScore } from "./games/sets";
import { sportOf } from "./games/sports";
import { oneLine } from "./one-line";
import { linkRefNames } from "./public-refs";
import { chunks, everyRow } from "./paged";
import { leagueAdminPath } from "./organizations";
import { senderKey } from "./sender-key";
import { linkOrigin, NO_SITE_URL, outboundOrigin } from "./site-url";
import { sendText, textingStatus } from "./sms";
import { createAdminClient, createClient, createPublicClient } from "./supabase/server";
import type { League } from "./types";

/**
 * Scores: saving, confirming, disputing and personal links. The rules are in games/scorecard.ts; the database checks
 * the parts that must hold when two people act at once (save_match_result, decide_dispute).
 *
 * Every exported function checks who is asking itself: an admin by requireLeagueAdmin, everyone else by their link's
 * token (the secret key is only used after that). A failed read throws; it never reads as "nothing there".
 */

/** The one answer for an unknown, expired, turned-off, archived or other season's link. */
export const NOT_WORKING = "This link isn't working. Ask your league admin for a new one.";
const FAILED = "Couldn't save that. Try again.";

type Db = ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createClient>>;

/** Throws on a failed read. */
function must<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(`Couldn't load: ${error.message}`);
  return data as T;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
export interface SeasonContext {
  eventId: string;
  seasonId: string;
  seasonSlug: string;
  seasonName: string;
  archived: boolean;
  entry: ScoreRole[];
  settings: ScorecardSettings;
  /** The season's Scorecards switch: nothing is texted until it's on */
  auto: boolean;
  league: League;
}

export async function seasonContext(db: Db, eventId: string): Promise<SeasonContext | null> {
  const row = must<{
    id: string;
    score_entry?: unknown;
    scorecards_auto?: boolean;
    seasons: { id: string; slug: string; name: string; archived_at: string | null } | null;
    leagues: League;
  } | null>(await db.from("events").select("*, seasons(*), leagues(*)").eq("id", eventId).maybeSingle());
  if (!row?.seasons) return null;
  const settings = effectiveScorecards(row.leagues, row);
  return {
    eventId: row.id,
    seasonId: row.seasons.id,
    seasonSlug: row.seasons.slug,
    seasonName: row.seasons.name,
    archived: !!row.seasons.archived_at,
    entry: settings.entry,
    settings,
    auto: !!row.scorecards_auto,
    league: row.leagues,
  };
}

const MATCH_COLUMNS =
  "id, event_id, day_id, court_id, starts_at, home_team_id, away_team_id, winner_team_id, format, sets, status, result_status, entered_by_team_id, bracket_id, match_sets(set_number, home_points, away_points), event_days(plays_on)";

export interface MatchRow {
  id: string;
  event_id: string;
  day_id: string | null;
  court_id: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  winner_team_id: string | null;
  format: MatchFormat["kind"];
  sets: number;
  status: "scheduled" | "final" | "forfeit" | "cancelled" | "postponed";
  result_status: ResultStatus;
  entered_by_team_id: string | null;
  bracket_id: string | null;
  /** Only where every column is read */
  exhibition?: boolean;
  match_sets: { set_number: number; home_points: number; away_points: number }[];
  event_days: { plays_on: string } | null;
}

async function loadMatch(db: Db, matchId: string) {
  if (!isUuid(matchId)) return null;
  return must<MatchRow | null>(await db.from("matches").select(MATCH_COLUMNS).eq("id", matchId).maybeSingle());
}

/** The format a score is checked against (a single-score sport can draw). */
export const formatOf = (sport: string, m: Pick<MatchRow, "format" | "sets">): MatchFormat => ({
  kind: m.format,
  sets: m.sets,
  ties: sportOf(sport).ties,
});

export const setsOf = (m: Pick<MatchRow, "match_sets">): SetScore[] =>
  [...m.match_sets].sort((a, b) => a.set_number - b.set_number).map((s) => ({ home: s.home_points, away: s.away_points }));

/** What's saved now, in the shape a save takes. */
export const scoreOf = (m: MatchRow): Score => ({
  status: m.status === "scheduled" ? "final" : m.status,
  sets: setsOf(m),
  forfeit: m.status === "forfeit" ? (m.winner_team_id === m.home_team_id ? "home" : "away") : null,
});

/** Today where the league plays, as YYYY-MM-DD. */
export const todayIn = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

/** When a game's score can first be entered: a few minutes before it starts, or on its day when it has no time. */
function opensAt(m: MatchRow, timeZone: string): number {
  if (m.starts_at) return new Date(m.starts_at).getTime() - OPENS_EARLY * 60_000;
  const day = m.event_days?.plays_on;
  return day ? zonedInstant(day, "00:00", timeZone).getTime() : 0;
}

interface RosterRow {
  team_id: string;
  player_id: string;
  is_captain: boolean;
  players: { first_name: string; last_name: string } | null;
}

const fullName = (p: { first_name: string; last_name: string } | null | undefined) =>
  p ? `${p.first_name} ${p.last_name}`.trim() : "Player";

async function loadRoster(db: Db, teamIds: (string | null)[]) {
  return must<RosterRow[]>(
    await db
      .from("team_players")
      .select("team_id, player_id, is_captain, players(first_name, last_name)")
      .in(
        "team_id",
        [...new Set(teamIds)].filter((t): t is string => !!t),
      )
      .limit(5000),
  );
}

/** Rows for a list of ids of any length (each piece a request of its own, side by side). */
async function inChunks<T>(
  ids: string[],
  page: (ids: string[], from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
) {
  return (await Promise.all(chunks(ids).map((part) => everyRow<T>((a, b) => page(part, a, b))))).flat();
}

/** Who saved each match's score last (through a link: which player or ref). */
async function lastSaves(db: Db, matchIds: string[]) {
  const rows = await inChunks<{ match_id: string; access_links: { player_id: string | null; official_id: string | null } | null }>(
    matchIds,
    (ids, a, b) =>
      db
        .from("activity_log")
        .select("match_id, access_links(player_id, official_id)")
        .in("match_id", ids)
        .in("action", ["result", "result_admin"])
        .order("id", { ascending: false })
        .range(a, b),
  );
  const last = new Map<string, { player_id: string | null; official_id: string | null } | null>();
  for (const r of rows) if (!last.has(r.match_id)) last.set(r.match_id, r.access_links);
  return last;
}

// ---------------------------------------------------------------------------
// Links: who a token is
// ---------------------------------------------------------------------------
export interface LinkPerson extends SeasonContext {
  linkId: string;
  name: string;
  /** Set for captains and players */
  playerId: string | null;
  officialId: string | null;
  teamId: string | null;
  role: "ref" | "captain" | "player";
  /** The night the link is for, and the one game when it's a ref's per-game one */
  night: string;
  matchId: string | null;
  /** When the link stops working (null: it doesn't) */
  expiresAt: string | null;
}

const onNight = (p: LinkPerson, m: MatchRow) =>
  p.matchId ? m.id === p.matchId : nightOf(m.event_days?.plays_on, m.starts_at, p.league.timezone) === p.night;

/** Whether this link may act on a game: its night's, or any of the season's for a ref (the database checks it again). */
const covers = (p: LinkPerson, m: MatchRow) => m.event_id === p.eventId && (p.role === "ref" || onNight(p, m));

interface LinkRow {
  id: string;
  token: string;
  kind: "ref" | "captain" | "player";
  event_id: string;
  player_id: string | null;
  official_id: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  plays_on: string | null;
  match_id?: string | null;
}

/**
 * The person a link belongs to, or null ("This link isn't working"). Roster membership, the season's archive and the
 * link itself are checked on every call. A link never signs anyone in.
 */
export async function resolveLink(token: unknown): Promise<LinkPerson | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const db = createAdminClient();
  const link = must<LinkRow | null>(await db.from("access_links").select("*").eq("token", token).maybeSingle());
  if (!link || link.revoked_at || (link.expires_at && new Date(link.expires_at).getTime() <= Date.now())) return null;
  const season = await seasonContext(db, link.event_id);
  if (!season || season.archived || !link.plays_on) return null;
  // A per-game link whose game was deleted (and likely made again) becomes one for that night
  const game = link.match_id
    ? must<{ id: string } | null>(await db.from("matches").select("id").eq("id", link.match_id).maybeSingle())
    : null;
  const base = { ...season, linkId: link.id, night: link.plays_on, matchId: game?.id ?? null, expiresAt: link.expires_at };
  if (link.kind === "ref") {
    if (season.league.has_refs === false) return null;
    const official = must<{ active: boolean; org_id: string; players: { first_name: string; last_name: string } | null } | null>(
      await db.from("officials").select("active, org_id, players(first_name, last_name)").eq("id", link.official_id!).maybeSingle(),
    );
    if (!official?.active || official.org_id !== season.league.org_id) return null;
    const listed = must<{ active: boolean } | null>(
      await db
        .from("league_officials")
        .select("active")
        .eq("league_id", season.league.id)
        .eq("official_id", link.official_id!)
        .maybeSingle(),
    );
    // Marked inactive, or taken off the league's refs
    if (!listed?.active) return null;
    return { ...base, name: fullName(official.players), playerId: null, officialId: link.official_id, teamId: null, role: "ref" };
  }
  const spot = must<RosterRow | null>(
    await db
      .from("team_players")
      .select("team_id, player_id, is_captain, players(first_name, last_name)")
      .eq("season_id", season.seasonId)
      .eq("player_id", link.player_id!)
      .maybeSingle(),
  );
  if (!spot) return null;
  return {
    ...base,
    name: fullName(spot.players),
    playerId: spot.player_id,
    officialId: null,
    teamId: spot.team_id,
    role: spot.is_captain ? "captain" : "player",
  };
}

const actorOf = (p: LinkPerson): Actor =>
  p.role === "ref" ? { kind: "ref", officialId: p.officialId! } : { kind: p.role, teamId: p.teamId! };

interface Extras {
  roster: RosterRow[];
  last: Awaited<ReturnType<typeof lastSaves>>;
  assignments: Parameters<typeof refFor>[1];
  disputed: Set<string>;
}

async function loadExtras(db: Db, ctx: SeasonContext, matches: MatchRow[]): Promise<Extras> {
  const ids = matches.map((m) => m.id);
  const [roster, last, assignments, disputes] = await Promise.all([
    loadRoster(
      db,
      matches.flatMap((m) => [m.home_team_id, m.away_team_id]),
    ),
    lastSaves(db, ids),
    db.from("ref_assignments").select("official_id, match_id, day_id, court_id").eq("event_id", ctx.eventId).limit(2000),
    inChunks<{ match_id: string }>(ids, (part, a, b) =>
      db
        .from("score_disputes")
        .select("match_id")
        .in("match_id", part)
        .eq("status", "open")
        .not("link_id", "is", null)
        .order("id")
        .range(a, b),
    ),
  ]);
  return {
    roster,
    last,
    assignments: must<{ official_id: string | null; match_id: string | null; day_id: string | null; court_id: string | null }[]>(
      assignments,
    ).map((a) => ({ officialId: a.official_id, matchId: a.match_id, dayId: a.day_id, courtId: a.court_id })),
    disputed: new Set(disputes.map((d) => d.match_id)),
  };
}

const teamRoster = (roster: RosterRow[], teamId: string | null) =>
  roster.filter((r) => r.team_id === teamId).map((r) => ({ playerId: r.player_id, isCaptain: r.is_captain }));

/** The players asked to check the score `enteredByTeam` entered. */
function askedFor(ctx: SeasonContext, m: MatchRow, x: Extras): string[] {
  if (m.result_status !== "entered" || !m.entered_by_team_id) return [];
  const by = x.last.get(m.id)?.player_id;
  const isCaptain = by ? x.roster.some((r) => r.player_id === by && r.is_captain) : true;
  const other = m.entered_by_team_id === m.home_team_id ? m.away_team_id : m.home_team_id;
  return askedToCheck(entrantRole(isCaptain, ctx.entry), teamRoster(x.roster, other));
}

function entryMatch(person: LinkPerson, m: MatchRow, x: Extras): EntryMatch {
  return {
    home: m.home_team_id,
    away: m.away_team_id,
    resultStatus: m.result_status,
    enteredByTeam: m.entered_by_team_id,
    ref: refFor({ id: m.id, dayId: m.day_id, courtId: m.court_id }, x.assignments),
    archived: person.archived,
    started: opensAt(m, person.league.timezone) <= Date.now(),
    calledOff: m.status === "cancelled" || m.status === "postponed",
    disputed: x.disputed.has(m.id),
    asked: !!person.playerId && askedFor(person, m, x).includes(person.playerId),
    refCanChange: !!x.last.get(m.id),
  };
}

export interface LinkPageData {
  person: {
    name: string;
    role: LinkPerson["role"];
    team: string | null;
    league: string;
    season: string;
    /** Why there are no boxes */ note: string | null;
  };
  today: string;
  night: string;
  /** The last day the link works, where the league plays */
  until: string | null;
  cards: LinkCard[];
  /** Set for a ref with a playoff game today: the page follows this event, as one game's score fills in another's teams */
  follow: string | null;
  /** The season's public page; null when the public can't open it */
  publicPage: string | null;
}

/** Read as an anonymous visitor, so a private season (or league, or organization) has no page to link to. */
async function seasonPage(ctx: SeasonContext): Promise<string | null> {
  const { data } = await createPublicClient()
    .from("seasons")
    .select("leagues!league_id!inner(organizations!org_id!inner(slug))")
    .eq("id", ctx.seasonId)
    .maybeSingle<{ leagues: { organizations: { slug: string } } }>();
  return data ? publicSeasonPath(data.leagues.organizations.slug, ctx.league, ctx.seasonSlug) : null;
}

/** What to call an event's playoff games, and their sides that aren't known yet. */
async function playoffNames(db: Db, eventId: string) {
  const [brackets, rows] = await Promise.all([
    db.from("brackets").select("key, name").eq("event_id", eventId),
    db
      .from("matches")
      .select(
        "id, bracket_key, part, bracket_round, position, home_source, away_source, if_necessary, format, sets, home_team_id, winner_team_id",
      )
      .eq("event_id", eventId)
      .not("bracket_key", "is", null)
      .limit(2000),
  ]);
  const name = new Map(must<{ key: string; name: string }[]>(brackets).map((b) => [b.key, b.name]));
  const games = must<(BracketRow & { id: string; home_team_id: string | null; winner_team_id: string | null })[]>(rows);
  const all = games.map(bracketMatch);
  // Only seeds that name a division need the names
  const divisions = all.some((m) => [m.home, m.away].some((s) => s.kind === "seed" && s.division !== undefined))
    ? must<{ name: string }[]>(
        await db
          .from("divisions")
          .select("name, season:seasons!inner(events!inner(id))")
          .eq("season.events.id", eventId)
          .order("sort_order")
          .returns<{ name: string }[]>(),
      ).map((d) => d.name)
    : undefined;
  return new Map(
    games.map((g, i) => {
      const own = all[i];
      const second = secondFinal(g, games);
      const side = (s: Source | null) => (s ? describeSource(s, all, name, own.bracket, divisions) : "To be set");
      const game = second === "yes" ? gameName(own, all).replace(" (if needed)", "") : gameName(own, all);
      return [
        g.id,
        { label: `${name.get(own.bracket) ?? "Playoffs"} · ${game}`, home: side(g.home_source), away: side(g.away_source), second },
      ];
    }),
  );
}

/**
 * A link holder's games (their team's, or the ones they ref) with what they may do on each. A ref's night has its
 * playoff games from the start, with placeholders until the teams are known. `season`: every game of the
 * season, for refs only. Null: the link is no good.
 */
export async function linkGames(token: unknown, season = false): Promise<LinkPageData | null> {
  const person = await resolveLink(token);
  if (!person || (season && person.role !== "ref")) return null;
  const db = createAdminClient();
  let q = db.from("matches").select(MATCH_COLUMNS).eq("event_id", person.eventId).order("starts_at").order("id").limit(2000);
  if (person.teamId) q = q.or(`home_team_id.eq.${person.teamId},away_team_id.eq.${person.teamId}`);
  const waits = person.role === "ref";
  const found = must<MatchRow[]>(await q).filter(
    (m) => ((m.home_team_id && m.away_team_id) || (waits && m.bracket_id)) && (season || onNight(person, m)),
  );
  const playoffs = found.some((m) => m.bracket_id) ? await playoffNames(db, person.eventId) : null;
  const all = found.filter((m) => playoffs?.get(m.id)?.second !== "no");
  const x = await loadExtras(db, person, all);
  const own = all.filter(
    (m) =>
      season ||
      person.role !== "ref" ||
      entryMatch(person, m, x).ref === person.officialId ||
      (!!m.bracket_id && person.settings.playoffs === "all"),
  );
  // A ref sent a link for a night they have no games on (Send scorecards now) is filling in: they get the night's
  const mine = own.length || person.role !== "ref" || person.matchId ? own : all;
  const [publicPage, teams, courts, asked] = await Promise.all([
    season ? null : seasonPage(person), // only the link's own page shows it
    db.from("teams").select("id, name").eq("season_id", person.seasonId),
    db
      .from("courts")
      .select("id, name, venues(name, nickname)")
      .in("id", [...new Set(mine.flatMap((m) => m.court_id ?? []))]),
    // Their own "That's not right" that's still waiting
    db.from("score_disputes").select("match_id").eq("status", "open").eq("link_id", person.linkId),
  ]);
  const teamName = new Map(must<{ id: string; name: string }[]>(teams).map((t) => [t.id, t.name]));
  const courtName = new Map(
    must<{ id: string; name: string; venues: { name: string; nickname: string | null } | null }[]>(courts).map((c) => [
      c.id,
      venueLabel(c.venues, c.name),
    ]),
  );
  mine.sort(byTimeThenVenue((m) => courtName.get(m.court_id ?? "")));
  const theirs = new Set(must<{ match_id: string }[]>(asked).map((d) => d.match_id));
  const refs = await linkRefNames(
    db,
    person.league,
    mine.map((m) => [m.id, m.status === "cancelled" || m.status === "postponed" ? null : entryMatch(person, m, x).ref]),
  );
  const actor = actorOf(person);
  const sport = sportOf(person.league.sport);
  const zone = person.league.timezone;
  return {
    person: {
      name: person.name,
      role: person.role,
      team: person.teamId ? (teamName.get(person.teamId) ?? "Team") : null,
      league: person.league.name,
      season: person.seasonName,
      // Sent a link anyway, or the setting changed since
      note: roleEnters(person.role, person.entry)
        ? null
        : `${entryLabel(person.entry)} enter scores this season, so there's nothing to fill in here.`,
    },
    publicPage,
    today: todayIn(zone),
    night: person.night,
    // It expires at the midnight that ends its last day
    until: person.expiresAt
      ? dayLabel(new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date(new Date(person.expiresAt).getTime() - 1000)))
      : null,
    cards: mine.map((m) => {
      const e = entryMatch(person, m, x);
      const format = formatOf(person.league.sport, m);
      const start = m.starts_at ? new Date(m.starts_at) : null;
      const names = playoffs?.get(m.id);
      const known = !!m.home_team_id && !!m.away_team_id && names?.second !== "maybe";
      return {
        id: m.id,
        pending: known ? null : names?.second === "maybe" ? "if-needed" : e.calledOff ? null : "teams",
        date: m.event_days?.plays_on ?? (start ? new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(start) : null),
        time: start ? start.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }) : null,
        court: (m.court_id && courtName.get(m.court_id)) || null,
        ref: refs.get(m.id),
        playoffs: !!m.bracket_id,
        label: names?.label ?? null,
        home: m.home_team_id ? (teamName.get(m.home_team_id) ?? "Team") : (names?.home ?? "To be set"),
        away: m.away_team_id ? (teamName.get(m.away_team_id) ?? "Team") : (names?.away ?? "To be set"),
        format,
        rules: setRulesFor(sport.key, format),
        setWord: sport.set,
        score: scoreOf(m),
        result: m.result_status,
        started: e.started,
        opensAt: e.started ? null : opensAt(m, zone),
        opens:
          e.started || !start
            ? null
            : new Date(opensAt(m, zone)).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }),
        off: e.calledOff,
        canSave: known && decideEntry(person.entry, actor, e).ok,
        toCheck: decideEntry(person.entry, actor, e, "confirm").ok,
        canDispute:
          (m.status === "final" || m.status === "forfeit") && !theirs.has(m.id) && decideEntry(person.entry, actor, e, "dispute").ok,
        mine: m.result_status === "entered" && m.entered_by_team_id === person.teamId,
        withAdmins: x.disputed.has(m.id) || theirs.has(m.id),
      };
    }),
    follow:
      person.role === "ref" && mine.some((m) => m.bracket_id && nightOf(m.event_days?.plays_on, m.starts_at, zone) === todayIn(zone))
        ? person.eventId
        : null,
  };
}

// ---------------------------------------------------------------------------
// Saving and confirming
// ---------------------------------------------------------------------------
export type SaveResult = { error: string } | { status: ResultStatus; warnings: string[]; moved: boolean };

function saveError(e: { code?: string; message: string }, byLink: boolean): { error: string } {
  if (e.code === "22023" || e.code === "55000") return { error: e.message };
  if (byLink && (e.code === "42501" || e.code === "P0002")) return { error: NOT_WORKING };
  return { error: FAILED };
}

const rpcArgs = (matchId: string, s: Score) => ({
  p_match: matchId,
  p_sets: s.sets,
  p_status: s.status,
  p_forfeit_winner: s.forfeit,
});

/** An admin saves (or clears, cancels, postpones) a score: confirmed, and nobody is asked again. */
export async function saveScoreAsAdmin(leagueId: string, matchId: string, input: unknown): Promise<SaveResult> {
  const { league, supabase } = await requireLeagueAdmin(leagueId);
  const m = await loadMatch(supabase, matchId);
  if (!m) return { error: "That game isn't there any more. Reload the page." };
  const ctx = await seasonContext(supabase, m.event_id);
  if (!ctx || ctx.league.id !== league.id) notFound();
  const decision = decideEntry(ctx.entry, { kind: "admin" }, {
    home: m.home_team_id,
    away: m.away_team_id,
    archived: ctx.archived,
    resultStatus: m.result_status,
  } as EntryMatch);
  if (!decision.ok) return { error: decision.reason };
  const format = formatOf(league.sport, m);
  const checked = checkScore(input, format, { rules: setRulesFor(league.sport, format) });
  if ("error" in checked) return checked;
  const { data, error } = await supabase.rpc("save_match_result", rpcArgs(m.id, checked.score));
  if (error) return saveError(error, false);
  return { status: (data as MatchRow).result_status, warnings: checked.warnings, moved: !!m.bracket_id };
}

/** An admin says a regular-season game is an exhibition (it doesn't count in the standings), or that it isn't. */
export async function markExhibition(leagueId: string, matchId: string, on: unknown): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const m = await loadMatch(supabase, matchId);
  if (!m) return { error: "That game isn't there any more. Reload the page." };
  const ctx = await seasonContext(supabase, m.event_id);
  if (!ctx || ctx.league.id !== league.id) notFound();
  if (ctx.archived) return { error: "This season is archived." };
  if (m.bracket_id) return { error: "A playoff game can't be an exhibition." };
  const { data, error } = await supabase
    .from("matches")
    .update({ exhibition: on === true })
    .eq("id", m.id)
    .select("id");
  if (error || !data.length)
    return { error: error?.code === "PGRST204" ? "Almost ready: try again in a minute." : "Couldn't save that. Try again." };
  await logAdminAction(league, user, "exhibition_changed", { detail: { season_id: ctx.seasonId } });
  return {};
}

async function linkSave(token: unknown, matchId: string, input: unknown, action: "save" | "confirm", seen?: unknown): Promise<SaveResult> {
  const person = await resolveLink(token);
  if (!person) return { error: NOT_WORKING };
  const db = createAdminClient();
  const m = await loadMatch(db, matchId);
  if (!m || !covers(person, m)) return { error: NOT_WORKING };
  // shortcut: two saves in the same instant still both land (the last one wins); compare in save_match_result if that ever matters
  // (the same score again is fine: a save whose answer never reached the phone)
  const now = JSON.stringify(scoreOf(m));
  if (action === "save" && JSON.stringify(seen) !== now && JSON.stringify(input) !== now)
    return { error: "Someone else saved this score. Check it, then save again if it's wrong." };
  const x = await loadExtras(db, person, [m]);
  const decision = decideEntry(person.entry, actorOf(person), entryMatch(person, m, x), action);
  if (!decision.ok) return { error: decision.reason };
  const format = formatOf(person.league.sport, m);
  const checked = checkScore(input, format, { complete: true, rules: setRulesFor(person.league.sport, format) });
  if ("error" in checked) return checked;
  if (checked.score.status === "forfeit" && person.role !== "ref" && action === "save")
    return { error: "Only a ref or an admin can do that." };
  const { data, error } = await db.rpc("save_match_result", {
    ...rpcArgs(m.id, checked.score),
    p_result_status: decision.status,
    p_entered_by_team: decision.enteredByTeam,
    p_link: person.linkId,
  });
  if (error) return saveError(error, true);
  if (decision.status === "entered") await notifyCheck(person, data as MatchRow & { id: string }, person.name);
  return { status: (data as MatchRow).result_status, warnings: checked.warnings, moved: !!m.bracket_id };
}

/** A captain, player or ref saves a score from their link. `seen`: the score their page showed, so an old page can't replace a newer score. */
export async function saveScoreByLink(token: unknown, matchId: string, input: unknown, seen: unknown) {
  return linkSave(token, matchId, input, "save", seen);
}

/** "Confirm": `seen` is the score they were shown, so one that changed meanwhile isn't confirmed. */
export async function confirmScore(token: unknown, matchId: string, seen: unknown) {
  return linkSave(token, matchId, seen, "confirm");
}

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------
const TRY_LATER = "Try again later.";

/**
 * "Not right?" on a public season (name required), or "That's not right" from a personal link (`token`; the name is
 * known). The score stays as it is until an admin decides. The caller handles bot traps.
 */
export async function openDispute(p: {
  matchId: string;
  score: unknown;
  note?: unknown;
  name?: unknown;
  token?: unknown;
}): Promise<{ error: string } | { ok: true }> {
  const db = createAdminClient();
  let person: LinkPerson | null = null;
  if (p.token !== undefined) {
    person = await resolveLink(p.token);
    if (!person) return { error: NOT_WORKING };
  } else {
    // Only what a signed-out visitor can see (public organization, league and season)
    if (!isUuid(p.matchId)) return { error: "That game isn't available." };
    const seen = must<{ id: string } | null>(await createPublicClient().from("matches").select("id").eq("id", p.matchId).maybeSingle());
    if (!seen) return { error: "That game isn't available." };
  }
  const m = await loadMatch(db, p.matchId);
  if (!m || (person && !covers(person, m))) return { error: person ? NOT_WORKING : "That game isn't available." };
  const ctx = person ?? (await seasonContext(db, m.event_id));
  if (!ctx) return { error: "That game isn't available." };
  if (ctx.archived) return { error: "This season is archived." };
  if (person) {
    const decision = decideEntry(person.entry, actorOf(person), entryMatch(person, m, await loadExtras(db, person, [m])), "dispute");
    if (!decision.ok) return { error: decision.reason };
  }
  if (m.status !== "final" && m.status !== "forfeit") return { error: "There's no score on this game yet." };

  const name = oneLine(person?.name ?? p.name);
  if (!name || name.length > 100) return { error: "Enter your name." };
  const note = typeof p.note === "string" ? p.note.trim() : "";
  if (note.length > 500) return { error: "Keep the note under 500 characters." };
  const checked = checkScore(p.score, formatOf(ctx.league.sport, m), { complete: true });
  if ("error" in checked) return checked;
  if (checked.score.status !== "final" && checked.score.status !== "forfeit") return { error: "That score doesn't look right." };
  if (JSON.stringify(checked.score) === JSON.stringify(scoreOf(m))) return { error: "That's the score that's already there." };

  // The limits are checked and the row added in one database function, so requests sent at once can't slip past
  const { data: id, error } = await db.rpc("open_score_dispute", {
    p_match: m.id,
    p_sets: checked.score.status === "final" ? checked.score.sets : null,
    p_forfeit_winner: checked.score.forfeit,
    p_name: name,
    p_note: note || null,
    p_player: person?.playerId ?? null,
    p_link: person?.linkId ?? null,
    p_sender: person ? null : await senderKey("dispute"),
  });
  if (error?.code === "54000") return { error: TRY_LATER };
  if (error) return saveError(error, !!person);
  await notifyDispute(ctx, m, { id: id as string, name, note, score: checked.score });
  return { ok: true };
}

/** Approve (saves the proposed score as confirmed) or deny. Refused if decided, or if a later playoff game has a score. */
export async function decideDispute(leagueId: string, disputeId: string, approve: boolean): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(disputeId) || typeof approve !== "boolean") return { error: FAILED };
  const dispute = must<{ matches: { events: { league_id: string } } } | null>(
    await supabase.from("score_disputes").select("matches!inner(events!inner(league_id))").eq("id", disputeId).maybeSingle(),
  );
  if (dispute?.matches.events.league_id !== league.id) notFound();
  const { error } = await supabase.rpc("decide_dispute", { p_dispute: disputeId, p_approve: approve });
  if (error) return saveError(error, false);
  await logAdminAction(league, user, "score_dispute_decided", { detail: { approved: approve } });
  return {};
}

// ---------------------------------------------------------------------------
// Making, sending and turning off links (admins)
// ---------------------------------------------------------------------------
export type LinkFor = { playerId: string } | { officialId: string };

export const linkPath = (token: string) => `/s/${token}`;

/**
 * The person's link for a night (or one game), made if needed. Call only after checking who is asking. Null: theirs was
 * turned off (`replaceOff`, an admin asking, makes a new one).
 */
export async function nightLink(eventId: string, who: LinkFor, night: string, matchId: string | null, replaceOff = false) {
  const { data, error } = await createAdminClient().rpc("scorecard_link", {
    p_event: eventId,
    p_player: "playerId" in who ? who.playerId : null,
    p_official: "officialId" in who ? who.officialId : null,
    p_night: night,
    p_match: matchId,
    p_token: newToken(),
    p_replace_off: replaceOff,
  });
  if (error) throw new Error(`Couldn't make a link: ${error.message}`);
  return data as string | null;
}

/** A season's games, rosters and refs, as the scorecard rules take them. `from`: only games starting after it. */
export async function sendData(db: Db, ctx: SeasonContext, from?: Date): Promise<{ games: SendGame[] } & SendPeople> {
  const [games, roster, officials, inactive, assignments] = await Promise.all([
    everyRow<
      Pick<
        MatchRow,
        | "id"
        | "starts_at"
        | "day_id"
        | "court_id"
        | "home_team_id"
        | "away_team_id"
        | "status"
        | "result_status"
        | "bracket_id"
        | "event_days"
      >
    >((a, b) => {
      const q = db
        .from("matches")
        .select("id, starts_at, day_id, court_id, home_team_id, away_team_id, status, result_status, bracket_id, event_days(plays_on)")
        .eq("event_id", ctx.eventId);
      return (from ? q.gte("starts_at", from.toISOString()) : q).order("starts_at").order("id").range(a, b);
    }),
    everyRow<{ player_id: string; team_id: string; is_captain: boolean }>((a, b) =>
      db
        .from("team_players")
        .select("player_id, team_id, is_captain")
        .eq("season_id", ctx.seasonId)
        .order("team_id")
        .order("player_id")
        .range(a, b),
    ),
    // Only this season's refs: one who was removed, or whom the league deactivated, is sent nothing
    everyRow<{ officials: { id: string; player_id: string } }>((a, b) =>
      db
        .from("event_officials")
        .select("officials!inner(id, player_id)")
        .eq("event_id", ctx.eventId)
        .eq("officials.org_id", ctx.league.org_id)
        .eq("officials.active", true)
        .order("official_id")
        .range(a, b),
    ),
    everyRow<{ official_id: string }>((a, b) =>
      db.from("league_officials").select("official_id").eq("league_id", ctx.league.id).eq("active", false).order("official_id").range(a, b),
    ),
    everyRow<{ official_id: string | null; match_id: string | null; day_id: string | null; court_id: string | null }>((a, b) =>
      db.from("ref_assignments").select("official_id, match_id, day_id, court_id").eq("event_id", ctx.eventId).order("id").range(a, b),
    ),
  ]);
  const reffed = ctx.league.has_refs !== false;
  return {
    games: games.map((m) => ({
      id: m.id,
      night: nightOf(m.event_days?.plays_on, m.starts_at, ctx.league.timezone),
      startsAt: m.starts_at,
      dayId: m.day_id,
      courtId: m.court_id,
      home: m.home_team_id,
      away: m.away_team_id,
      off: m.status === "cancelled" || m.status === "postponed",
      done: m.status === "final" || m.status === "forfeit",
      confirmed: m.result_status === "confirmed",
      playoffs: !!m.bracket_id,
    })),
    roster: roster.map((r) => ({ playerId: r.player_id, teamId: r.team_id, isCaptain: r.is_captain })),
    officials: officials
      .filter((o) => reffed && !inactive.some((x) => x.official_id === o.officials.id))
      .map((o) => ({ officialId: o.officials.id, playerId: o.officials.player_id })),
    assignments: (reffed ? assignments : []).map((a) => ({
      officialId: a.official_id,
      matchId: a.match_id,
      dayId: a.day_id,
      courtId: a.court_id,
    })),
  };
}

/**
 * Checks the person belongs to this league's season, then gives their link for `night` (else their next one). `night`
 * comes from the browser, so it has to be one they have a game on.
 */
async function adminLink(leagueId: string, seasonId: string, who: LinkFor, night?: string) {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(seasonId)) notFound();
  const event = must<{ id: string } | null>(
    await supabase.from("events").select("id").eq("season_id", seasonId).eq("league_id", league.id).maybeSingle(),
  );
  if (!event) notFound();
  const ctx = await seasonContext(supabase, event.id);
  if (!ctx) notFound();
  if (ctx.archived) return { error: "This season is archived." };
  if (!isUuid("playerId" in who ? who.playerId : who.officialId)) return { error: FAILED };
  const data = await sendData(supabase, ctx);
  let playerId: string;
  if ("playerId" in who) {
    if (!data.roster.some((r) => r.playerId === who.playerId)) return { error: "They're not on a team this season." };
    playerId = who.playerId;
  } else {
    const official = data.officials.find((o) => o.officialId === who.officialId);
    if (!official) return { error: "They're not a ref here." };
    playerId = official.playerId;
  }
  // Their games, whoever enters scores here: the same rules as sending, asked for one person
  const games = data.games.map((g) => ({ ...g, done: false }));
  const theirs = scorecards({ ...ctx.settings, entry: ["refs", "players"], refs: "night" }, games, data).filter((c) =>
    "playerId" in who ? c.kind === "team" && c.playerId === playerId : c.officialId === who.officialId,
  );
  const nights = linkNights(
    theirs.map((c) => c.night),
    todayIn(ctx.league.timezone),
  );
  const picked = night === undefined ? nights[0] : nights.find((n) => n === night);
  if (!picked) return { error: night === undefined ? "They have no games yet." : "They have no game that night." };
  const token = (await nightLink(event.id, who, picked, null, true))!;
  const player = must<{ first_name: string; last_name: string } | null>(
    await supabase.from("players").select("first_name, last_name").eq("id", playerId).maybeSingle(),
  );
  return { league, supabase, user, ctx, playerId, token, night: picked, name: fullName(player) };
}

export async function createLink(
  leagueId: string,
  seasonId: string,
  who: LinkFor,
  night?: string,
): Promise<{ error: string } | { url: string }> {
  const r = await adminLink(leagueId, seasonId, who, night);
  return "error" in r ? { error: r.error! } : { url: `${await linkOrigin()}${linkPath(r.token)}` };
}

export async function emailLink(leagueId: string, seasonId: string, who: LinkFor, night?: string): Promise<{ error?: string }> {
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const r = await adminLink(leagueId, seasonId, who, night);
  if ("error" in r) return { error: r.error };
  const contact = must<{ email: string | null } | null>(
    await r.supabase.from("player_contacts").select("email").eq("player_id", r.playerId).maybeSingle(),
  );
  if (!contact?.email) return { error: "They have no email on file." };
  const sent = await sendEmail({
    from: leagueSender(r.ctx.league),
    to: contact.email,
    ...noticeEmail({
      subject: `Your ${r.ctx.league.name} score link for ${shortNight(r.night)}`,
      lines: [
        `Hi ${oneLine(r.name)},`,
        `This is your link for your ${shortNight(r.night)} games (${oneLine(r.ctx.seasonName)}). Keep it to yourself: anyone with it can act as you.`,
      ],
      link: `${origin}${linkPath(r.token)}`,
      linkText: "Open your games",
      ...("officialId" in who && { more: { link: `${origin}${linkPath(r.token)}/schedule`, linkText: "Score any game" } }),
    }),
  });
  if (sent.error) return { error: sent.error };
  await logAdminAction(r.league, r.user, "score_link_sent", { detail: { player_id: r.playerId } });
  return {};
}

export async function turnOffLink(leagueId: string, linkId: string): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(linkId)) return { error: FAILED };
  const link = must<{ kind: string; event_id: string; official_id: string | null; events: { league_id: string } } | null>(
    await supabase.from("access_links").select("kind, event_id, official_id, events!inner(league_id)").eq("id", linkId).maybeSingle(),
  );
  if (link?.events.league_id !== league.id) notFound();
  const off = supabase.from("access_links").update({ revoked_at: new Date().toISOString() });
  // A ref's row on the Referees page stands for all their nights' links
  const { error } = await (link.kind === "ref"
    ? off.eq("event_id", link.event_id).eq("official_id", link.official_id!).is("revoked_at", null)
    : off.eq("id", linkId));
  if (error) return { error: FAILED };
  await logAdminAction(league, user, "score_link_off");
  return {};
}

// ---------------------------------------------------------------------------
// Notifications: sent after the reply, and never fail the save. One event, one email per person, and no one's
// contact info in anyone's message.
// ---------------------------------------------------------------------------
type Mail = Omit<Parameters<typeof sendEmail>[0], "idempotencyKey">;
/** One per person (not per address: two people can share one, and each has their own link). */
interface Message {
  person: string;
  mail?: Mail;
  text?: { to: string; body: string };
}

async function deliver(key: string, messages: Message[]) {
  await Promise.all(
    messages.flatMap(({ person, mail, text }) => [
      mail && sendEmail({ ...mail, idempotencyKey: `${key}-${person}` }),
      text && sendText(text.to, text.body),
    ]),
  );
}

function later(run: () => Promise<void>) {
  after(async () => {
    try {
      await run();
    } catch (e) {
      console.error("Score notification failed", e);
    }
  });
}

async function teamNames(db: Db, m: MatchRow) {
  const teams = must<{ id: string; name: string }[]>(
    await db.from("teams").select("id, name").in("id", [m.home_team_id!, m.away_team_id!]),
  );
  const name = (id: string | null) => oneLine(teams.find((t) => t.id === id)?.name) || "Team";
  return { home: name(m.home_team_id), away: name(m.away_team_id) };
}

/** League texts need the campaign approved and the season's switch on, and an organization that collects phones. */
async function textsFor(db: Db, ctx: SeasonContext) {
  if (!ctx.auto || ctx.settings.channel === "email" || !(await textingStatus()).ready) return false;
  const org = must<{ contact_rule: string }>(await db.from("organizations").select("contact_rule").eq("id", ctx.league.org_id).single());
  return org.contact_rule !== "email";
}

/** Tells whoever is asked to check an entered score, with their own link for that game's night. */
async function notifyCheck(ctx: SeasonContext, saved: MatchRow, by: string) {
  const origin = await outboundOrigin();
  // The Scores page tells the admins why nothing is going out
  if (!origin) return console.error("Score check not sent: SITE_URL is not set");
  later(async () => {
    const db = createAdminClient();
    const m = await loadMatch(db, saved.id);
    if (!m) return;
    const x = await loadExtras(db, ctx, [m]);
    const asked = askedFor(ctx, m, x);
    if (!asked.length) return;
    // The first time a score waits, then at most once every few hours however often it's re-saved
    if (!must<boolean>(await db.rpc("claim_check_notice", { p_match: m.id }))) return;
    const [{ home, away }, contacts, texts] = await Promise.all([
      teamNames(db, m),
      db.from("player_contacts").select("player_id, email, phone").in("player_id", asked),
      textsFor(db, ctx),
    ]);
    const night = nightOf(m.event_days?.plays_on, m.starts_at, ctx.league.timezone);
    // Who entered it, as each reader may see the name: captains in full, players as the public setting says
    const org = must<PrivacyColumns & { multiple_leagues: boolean }>(
      await db.from("organizations").select("*").eq("id", ctx.league.org_id).single(),
    );
    const entrant = x.roster.find((r) => fullName(r.players) === by)?.players;
    const hide = !!entrant && !effectivePrivacy(org, ctx.league).publicLastNames;
    const short = hide ? shortName(entrant.first_name, entrant.last_name) : by;
    const messages: Message[] = [];
    for (const c of must<{ player_id: string; email: string | null; phone: string | null }[]>(contacts)) {
      const spot = x.roster.find((r) => r.player_id === c.player_id);
      if (!spot || !channelsFor("text", c, texts, "").length) continue;
      // Null when the admin turned their link for that night off: it isn't quietly replaced
      const token = night && (await nightLink(ctx.eventId, { playerId: c.player_id }, night, null));
      const url = token ? `${origin}${linkPath(token)}` : null;
      const line = `${oneLine(spot.is_captain ? by : short)} entered ${home} vs ${away}: ${scoreText(scoreOf(m), home, away)}`;
      const message: Message = { person: c.player_id };
      if (c.email) {
        message.mail = {
          from: leagueSender(ctx.league),
          to: c.email,
          ...noticeEmail({
            subject: `Check this score: ${home} vs ${away}`,
            lines: [`Hi ${oneLine(fullName(spot.players))},`, line, "Please confirm it, or say what's not right."],
            link: url,
            linkText: "Check this score",
          }),
        };
      }
      if (texts && c.phone) message.text = { to: c.phone, body: `${textFrom(ctx.league.name)} ${line}.${url ? ` Check it: ${url}` : ""}` };
      messages.push(message);
    }
    const version = createHash("sha256")
      .update(JSON.stringify(scoreOf(m)))
      .digest("hex")
      .slice(0, 16);
    await deliver(`check-${m.id}-${version}`, messages);
  });
}

/** League and organization admins hear about a dispute. */
async function notifyDispute(ctx: SeasonContext, m: MatchRow, d: { id: string; name: string; note: string; score: Score }) {
  const origin = await outboundOrigin();
  if (!origin) return console.error("Score dispute email not sent: SITE_URL is not set");
  later(async () => {
    const db = createAdminClient();
    const [{ home, away }, leagueAdmins, orgAdmins, org] = await Promise.all([
      teamNames(db, m),
      db.from("league_admins").select("user_id").eq("league_id", ctx.league.id),
      db.from("org_admins").select("user_id").eq("org_id", ctx.league.org_id),
      db.from("organizations").select("slug").eq("id", ctx.league.org_id).single(),
    ]);
    const ids = [
      ...new Set([...must<{ user_id: string }[]>(leagueAdmins), ...must<{ user_id: string }[]>(orgAdmins)].map((a) => a.user_id)),
    ];
    const emails = await Promise.all(ids.map(async (id) => (await db.auth.admin.getUserById(id)).data.user?.email));
    const url = `${origin}${leagueAdminPath(must<{ slug: string }>(org).slug, ctx.league.slug)}/seasons/${ctx.seasonSlug}/scores`;
    const lines = [
      `${d.name} says the score of ${home} vs ${away} isn't right.`,
      `Now: ${scoreText(scoreOf(m), home, away)}`,
      `They say: ${scoreText(d.score, home, away)}`,
      ...(d.note ? [`Note: ${oneLine(d.note)}`] : []),
    ];
    const message = noticeEmail({ subject: `Score dispute: ${home} vs ${away}`, lines, link: url, linkText: "Approve or deny" });
    const messages: Message[] = ids.flatMap((id, i) =>
      emails[i] ? [{ person: id, mail: { from: leagueSender(ctx.league), to: emails[i], ...message } }] : [],
    );
    if (await textsFor(db, ctx)) {
      const players = must<{ user_id: string; player_id: string }[]>(
        await db.from("admin_players").select("user_id, player_id").eq("org_id", ctx.league.org_id).in("user_id", ids),
      );
      const phones = must<{ player_id: string; phone: string | null }[]>(
        await db
          .from("player_contacts")
          .select("player_id, phone")
          .in(
            "player_id",
            players.map((p) => p.player_id),
          ),
      );
      for (const p of players) {
        const to = phones.find((c) => c.player_id === p.player_id)?.phone;
        if (to)
          messages.push({
            person: p.user_id,
            text: { to, body: `${textFrom(ctx.league.name)} Score dispute: ${home} vs ${away}. ${url}` },
          });
      }
    }
    await deliver(`dispute-${d.id}`, messages);
  });
}
