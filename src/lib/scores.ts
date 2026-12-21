import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { isUuid } from "./accounts";
import { logAdminAction } from "./activity";
import { requireLeagueAdmin } from "./auth";
import { leagueSender, noticeEmail, sendEmail } from "./email";
import { newToken, zonedInstant } from "./games/links";
import {
  askedToCheck,
  checkScore,
  decideEntry,
  effectiveEntry,
  entrantRole,
  refFor,
  setRulesFor,
  type Actor,
  type EntryMatch,
  type ResultStatus,
  type Score,
  type ScoreRole,
} from "./games/scorecard";
import type { MatchFormat, SetScore } from "./games/sets";
import { sportOf } from "./games/sports";
import { leagueAdminPath } from "./organizations";
import { linkOrigin } from "./site-url";
import { sendText, textingOn } from "./sms";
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
export const NOT_WORKING = "This link isn't working.";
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
  league: League;
}

async function seasonContext(db: Db, eventId: string): Promise<SeasonContext | null> {
  const row = must<{
    id: string;
    score_entry?: unknown;
    seasons: { id: string; slug: string; name: string; archived_at: string | null } | null;
    leagues: League;
  } | null>(await db.from("events").select("*, seasons(*), leagues(*)").eq("id", eventId).maybeSingle());
  if (!row?.seasons) return null;
  return {
    eventId: row.id,
    seasonId: row.seasons.id,
    seasonSlug: row.seasons.slug,
    seasonName: row.seasons.name,
    archived: !!row.seasons.archived_at,
    entry: effectiveEntry(row.leagues.score_entry, row.score_entry),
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

function hasStarted(m: MatchRow, timeZone: string): boolean {
  if (m.starts_at) return new Date(m.starts_at).getTime() <= Date.now();
  const day = m.event_days?.plays_on;
  return !day || zonedInstant(day, "00:00", timeZone).getTime() <= Date.now();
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
        teamIds.filter((t): t is string => !!t),
      )
      .limit(5000),
  );
}

/** Who saved each match's score last (through a link: which player or ref). */
async function lastSaves(db: Db, matchIds: string[]) {
  const rows = must<{ match_id: string; access_links: { player_id: string | null; official_id: string | null } | null }[]>(
    await db
      .from("activity_log")
      .select("match_id, access_links(player_id, official_id)")
      .in("match_id", matchIds)
      .in("action", ["result", "result_admin"])
      .order("id", { ascending: false })
      .limit(5000),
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
}

interface LinkRow {
  id: string;
  token: string;
  kind: "ref" | "captain" | "player";
  event_id: string;
  player_id: string | null;
  official_id: string | null;
  expires_at: string | null;
  revoked_at: string | null;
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
  if (!season || season.archived) return null;
  const base = { ...season, linkId: link.id };
  if (link.kind === "ref") {
    const official = must<{ active: boolean; org_id: string; players: { first_name: string; last_name: string } | null } | null>(
      await db.from("officials").select("active, org_id, players(first_name, last_name)").eq("id", link.official_id!).maybeSingle(),
    );
    if (!official?.active || official.org_id !== season.league.org_id) return null;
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
    db.from("score_disputes").select("match_id").in("match_id", ids).eq("status", "open").not("link_id", "is", null),
  ]);
  return {
    roster,
    last,
    assignments: must<{ official_id: string | null; match_id: string | null; day_id: string | null; court_id: string | null }[]>(
      assignments,
    ).map((a) => ({ officialId: a.official_id, matchId: a.match_id, dayId: a.day_id, courtId: a.court_id })),
    disputed: new Set(must<{ match_id: string }[]>(disputes).map((d) => d.match_id)),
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
    started: hasStarted(m, person.league.timezone),
    calledOff: m.status === "cancelled" || m.status === "postponed",
    disputed: x.disputed.has(m.id),
    asked: !!person.playerId && askedFor(person, m, x).includes(person.playerId),
    refCanChange: !!person.officialId && x.last.get(m.id)?.official_id === person.officialId,
  };
}

export interface LinkGame {
  match: MatchRow;
  home: string;
  away: string;
  score: Score;
  canSave: boolean;
  /** "Check this score": they're asked to confirm it or say it's not right */
  toCheck: boolean;
}

/** A link holder's games (their team's, or the ones they ref), in time order, with what they may do on each. */
export async function linkGames(token: unknown): Promise<{ person: LinkPerson; games: LinkGame[] } | null> {
  const person = await resolveLink(token);
  if (!person) return null;
  const db = createAdminClient();
  let q = db.from("matches").select(MATCH_COLUMNS).eq("event_id", person.eventId).order("starts_at").order("id").limit(2000);
  if (person.teamId) q = q.or(`home_team_id.eq.${person.teamId},away_team_id.eq.${person.teamId}`);
  const all = must<MatchRow[]>(await q).filter((m) => m.home_team_id && m.away_team_id);
  const x = await loadExtras(db, person, all);
  const mine = all.filter((m) => person.role !== "ref" || entryMatch(person, m, x).ref === person.officialId);
  const teams = must<{ id: string; name: string }[]>(await db.from("teams").select("id, name").eq("season_id", person.seasonId));
  const name = new Map(teams.map((t) => [t.id, t.name]));
  const actor = actorOf(person);
  return {
    person,
    games: mine.map((match) => {
      const e = entryMatch(person, match, x);
      return {
        match,
        home: name.get(match.home_team_id!) ?? "Team",
        away: name.get(match.away_team_id!) ?? "Team",
        score: scoreOf(match),
        canSave: decideEntry(person.entry, actor, e).ok,
        toCheck: decideEntry(person.entry, actor, e, "confirm").ok,
      };
    }),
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

async function linkSave(token: unknown, matchId: string, input: unknown, action: "save" | "confirm"): Promise<SaveResult> {
  const person = await resolveLink(token);
  if (!person) return { error: NOT_WORKING };
  const db = createAdminClient();
  const m = await loadMatch(db, matchId);
  if (!m || m.event_id !== person.eventId) return { error: NOT_WORKING };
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

/** A captain, player or ref saves a score from their link. */
export async function saveScoreByLink(token: unknown, matchId: string, input: unknown) {
  return linkSave(token, matchId, input, "save");
}

/** "Confirm": `seen` is the score they were shown, so one that changed meanwhile isn't confirmed. */
export async function confirmScore(token: unknown, matchId: string, seen: unknown) {
  return linkSave(token, matchId, seen, "confirm");
}

// ---------------------------------------------------------------------------
// Disputes
// ---------------------------------------------------------------------------
const OPEN_PER_GAME = 3;
const PUBLIC_PER_HOUR = 5;

async function publicSender() {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(`recgames-dispute:${ip}`).digest("hex").slice(0, 32);
}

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
  if (!m || (person && m.event_id !== person.eventId)) return { error: person ? NOT_WORKING : "That game isn't available." };
  const ctx = person ?? (await seasonContext(db, m.event_id));
  if (!ctx) return { error: "That game isn't available." };
  if (ctx.archived) return { error: "This season is archived." };
  if (person) {
    const decision = decideEntry(person.entry, actorOf(person), entryMatch(person, m, await loadExtras(db, person, [m])), "dispute");
    if (!decision.ok) return { error: decision.reason };
  }
  if (m.status !== "final" && m.status !== "forfeit") return { error: "There's no score on this game yet." };

  const name = person?.name ?? (typeof p.name === "string" ? p.name.trim() : "");
  if (!name || name.length > 100) return { error: "Enter your name." };
  const note = typeof p.note === "string" ? p.note.trim() : "";
  if (note.length > 500) return { error: "Keep the note under 500 characters." };
  const checked = checkScore(p.score, formatOf(ctx.league.sport, m), { complete: true });
  if ("error" in checked) return checked;
  if (checked.score.status !== "final" && checked.score.status !== "forfeit") return { error: "That score doesn't look right." };
  if (JSON.stringify(checked.score) === JSON.stringify(scoreOf(m))) return { error: "That's the score that's already there." };

  const sender = person ? null : await publicSender();
  const open = must<{ link_id: string | null }[]>(
    await db.from("score_disputes").select("link_id").eq("match_id", m.id).eq("status", "open"),
  );
  if (person && open.some((d) => d.link_id === person.linkId)) return { error: "An admin already has yours." };
  if (!person) {
    if (open.length >= OPEN_PER_GAME) return { error: "Admins already have this one to check." };
    const { count, error } = await db
      .from("score_disputes")
      .select("id", { count: "exact", head: true })
      .eq("sender_key", sender!)
      .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
    if (error) return { error: FAILED };
    if ((count ?? 0) >= PUBLIC_PER_HOUR) return { error: "You've sent a few already. Try again in an hour." };
  }

  const { data: saved, error } = await db
    .from("score_disputes")
    .insert({
      match_id: m.id,
      sets: checked.score.status === "final" ? checked.score.sets : null,
      forfeit_winner: checked.score.forfeit,
      name,
      note: note || null,
      player_id: person?.playerId ?? null,
      link_id: person?.linkId ?? null,
      sender_key: sender,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) return { error: FAILED };
  await notifyDispute(ctx, m, { id: saved.id, name, note, score: checked.score });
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

/** The person's live link, or a new one. Call only after checking they belong to this season. */
async function liveLink(eventId: string, who: LinkFor, team: { teamId: string; isCaptain: boolean } | null): Promise<string> {
  const db = createAdminClient();
  const find = async () => {
    const q = db.from("access_links").select("token, expires_at").eq("event_id", eventId).is("revoked_at", null);
    const rows = must<{ token: string; expires_at: string | null }[]>(
      await ("playerId" in who
        ? q.eq("player_id", who.playerId).neq("kind", "ref")
        : q.eq("official_id", who.officialId).eq("kind", "ref")),
    );
    return rows.find((r) => !r.expires_at || new Date(r.expires_at).getTime() > Date.now())?.token;
  };
  const have = await find();
  if (have) return have;
  const token = newToken();
  const { error } = await db.from("access_links").insert({
    token,
    event_id: eventId,
    ...("playerId" in who
      ? { kind: team!.isCaptain ? "captain" : "player", team_id: team!.teamId, player_id: who.playerId }
      : { kind: "ref", official_id: who.officialId }),
  });
  if (!error) return token;
  // Someone else made it at the same moment
  const raced = error.code === "23505" ? await find() : undefined;
  if (!raced) throw new Error(`Couldn't make a link: ${error.message}`);
  return raced;
}

/** Checks the person belongs to this league's season, then gives their link (and address, when they have an email). */
async function adminLink(leagueId: string, seasonId: string, who: LinkFor) {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(seasonId)) notFound();
  const event = must<{ id: string } | null>(
    await supabase.from("events").select("id").eq("season_id", seasonId).eq("league_id", league.id).maybeSingle(),
  );
  if (!event) notFound();
  const ctx = await seasonContext(supabase, event.id);
  if (!ctx) notFound();
  if (ctx.archived) return { error: "This season is archived." };
  let team = null;
  let playerId: string;
  if ("playerId" in who) {
    if (!isUuid(who.playerId)) return { error: FAILED };
    const spot = must<{ team_id: string; is_captain: boolean } | null>(
      await supabase
        .from("team_players")
        .select("team_id, is_captain")
        .eq("season_id", seasonId)
        .eq("player_id", who.playerId)
        .maybeSingle(),
    );
    if (!spot) return { error: "They're not on a team this season." };
    team = { teamId: spot.team_id, isCaptain: spot.is_captain };
    playerId = who.playerId;
  } else {
    if (!isUuid(who.officialId)) return { error: FAILED };
    const official = must<{ player_id: string } | null>(
      await supabase
        .from("officials")
        .select("player_id")
        .eq("id", who.officialId)
        .eq("org_id", league.org_id)
        .eq("active", true)
        .maybeSingle(),
    );
    if (!official) return { error: "They're not a ref here." };
    playerId = official.player_id;
  }
  const token = await liveLink(event.id, who, team);
  return { league, supabase, user, ctx, playerId, url: `${await linkOrigin()}${linkPath(token)}` };
}

export async function createLink(leagueId: string, seasonId: string, who: LinkFor): Promise<{ error: string } | { url: string }> {
  const r = await adminLink(leagueId, seasonId, who);
  return "error" in r ? { error: r.error! } : { url: r.url };
}

export async function emailLink(leagueId: string, seasonId: string, who: LinkFor): Promise<{ error?: string }> {
  const r = await adminLink(leagueId, seasonId, who);
  if ("error" in r) return { error: r.error };
  const contact = must<{ email: string | null } | null>(
    await r.supabase.from("player_contacts").select("email").eq("player_id", r.playerId).maybeSingle(),
  );
  if (!contact?.email) return { error: "They have no email on file." };
  const sent = await sendEmail({
    from: leagueSender(r.ctx.league),
    to: contact.email,
    ...noticeEmail({
      subject: `Your ${r.ctx.league.name} score link`,
      lines: [`This is your link for ${r.ctx.seasonName} scores. Keep it to yourself: anyone with it can act as you.`],
      link: r.url,
      linkText: "Open your games",
    }),
  });
  if (sent.error) return { error: sent.error };
  await logAdminAction(r.league, r.user, "score_link_sent", { detail: { player_id: r.playerId } });
  return {};
}

export async function turnOffLink(leagueId: string, linkId: string): Promise<{ error?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(linkId)) return { error: FAILED };
  const link = must<{ events: { league_id: string } } | null>(
    await supabase.from("access_links").select("events!inner(league_id)").eq("id", linkId).maybeSingle(),
  );
  if (link?.events.league_id !== league.id) notFound();
  const { error } = await supabase.from("access_links").update({ revoked_at: new Date().toISOString() }).eq("id", linkId);
  if (error) return { error: FAILED };
  await logAdminAction(league, user, "score_link_off");
  return {};
}

// ---------------------------------------------------------------------------
// Notifications: sent after the reply, and never fail the save. One event, one email per person, and no one's
// contact info in anyone's message.
// ---------------------------------------------------------------------------
type Mail = Omit<Parameters<typeof sendEmail>[0], "idempotencyKey">;

async function deliver(key: string, mail: Mail[], texts: { to: string; body: string }[]) {
  const byPerson = new Map(mail.map((m) => [m.to.toLowerCase(), m]));
  await Promise.all(
    [...byPerson].map(([to, m]) =>
      sendEmail({ ...m, idempotencyKey: `${key}-${createHash("sha256").update(to).digest("hex").slice(0, 16)}` }),
    ),
  );
  if (textingOn()) await Promise.all([...new Map(texts.map((t) => [t.to, t])).values()].map((t) => sendText(t.to, t.body)));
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
  const name = (id: string | null) => teams.find((t) => t.id === id)?.name ?? "Team";
  return { home: name(m.home_team_id), away: name(m.away_team_id) };
}

export const scoreText = (s: Score, home: string, away: string) =>
  s.status === "forfeit"
    ? `${s.forfeit === "home" ? away : home} forfeited`
    : s.status === "final"
      ? s.sets.map((x) => `${x.home}-${x.away}`).join(", ") || "no score"
      : s.status;

/** Tells whoever is asked to check an entered score, with their own link. */
async function notifyCheck(ctx: SeasonContext, saved: MatchRow, by: string) {
  const origin = await linkOrigin();
  later(async () => {
    const db = createAdminClient();
    const m = await loadMatch(db, saved.id);
    if (!m) return;
    const x = await loadExtras(db, ctx, [m]);
    const asked = askedFor(ctx, m, x);
    if (!asked.length) return;
    const [{ home, away }, contacts, links] = await Promise.all([
      teamNames(db, m),
      db.from("player_contacts").select("player_id, email, phone").in("player_id", asked),
      db.from("access_links").select("player_id, revoked_at").eq("event_id", ctx.eventId).in("player_id", asked),
    ]);
    const had = must<{ player_id: string; revoked_at: string | null }[]>(links);
    const mail: Mail[] = [];
    const texts: { to: string; body: string }[] = [];
    for (const c of must<{ player_id: string; email: string | null; phone: string | null }[]>(contacts)) {
      const spot = x.roster.find((r) => r.player_id === c.player_id);
      if (!spot || (!c.email && !(c.phone && textingOn()))) continue;
      // A link the admin turned off isn't quietly replaced
      const mine = had.filter((l) => l.player_id === c.player_id);
      const off = mine.length > 0 && mine.every((l) => l.revoked_at);
      const url = off
        ? null
        : `${origin}${linkPath(await liveLink(ctx.eventId, { playerId: c.player_id }, { teamId: spot.team_id, isCaptain: spot.is_captain }))}`;
      const line = `${by} entered ${home} vs ${away}: ${scoreText(scoreOf(m), home, away)}`;
      if (c.email) {
        mail.push({
          from: leagueSender(ctx.league),
          to: c.email,
          ...noticeEmail({
            subject: `Check this score: ${home} vs ${away}`,
            lines: [line, "Please confirm it, or say what's not right."],
            link: url,
            linkText: "Check this score",
          }),
        });
      }
      if (c.phone) texts.push({ to: c.phone, body: `${ctx.league.name}: ${line}.${url ? ` Check it: ${url}` : ""}` });
    }
    await deliver(
      `check-${m.id}-${createHash("sha256")
        .update(JSON.stringify(scoreOf(m)))
        .digest("hex")
        .slice(0, 16)}`,
      mail,
      texts,
    );
  });
}

/** League and organization admins hear about a dispute. */
async function notifyDispute(ctx: SeasonContext, m: MatchRow, d: { id: string; name: string; note: string; score: Score }) {
  const origin = await linkOrigin();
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
      ...(d.note ? [`Note: ${d.note}`] : []),
    ];
    const message = noticeEmail({ subject: `Score dispute: ${home} vs ${away}`, lines, link: url, linkText: "Approve or deny" });
    const mail = emails.filter((e): e is string => !!e).map((to) => ({ from: leagueSender(ctx.league), to, ...message }));
    let texts: { to: string; body: string }[] = [];
    if (textingOn()) {
      const players = must<{ player_id: string }[]>(
        await db.from("admin_players").select("player_id").eq("org_id", ctx.league.org_id).in("user_id", ids),
      );
      texts = must<{ phone: string | null }[]>(
        await db
          .from("player_contacts")
          .select("phone")
          .in(
            "player_id",
            players.map((p) => p.player_id),
          ),
      ).flatMap((c) => (c.phone ? [{ to: c.phone, body: `${ctx.league.name} score dispute: ${home} vs ${away}. ${url}` }] : []));
    }
    await deliver(`dispute-${d.id}`, mail, texts);
  });
}
