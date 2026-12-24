"use server";

import { hexColor } from "@/lib/hex-color";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { logAdminAction } from "@/lib/activity";
import { isUuid, typedNameMatches } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { weeksUntil } from "@/lib/games/season-nights";
import { parseTeamCsv } from "@/lib/games/team-import";
import { linkPlayer, samePersonCheck, type Candidate } from "@/lib/player-match";
import { leagueAdminPath } from "@/lib/organizations";
import { RESERVED_SEASON_SLUGS } from "@/lib/reserved";
import { allPlayers, cleanDate, createPlayer, playerInOrg, readContact, seasonInLeague, teamInLeague, text } from "@/lib/roster";
import type { ImportAnswers, TeamImportPreview } from "@/lib/season-types";
import { seasonSource } from "@/lib/season-source";
import { slugify } from "@/lib/slug";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/types";
import { askBeforeReuse, MAX_ADDRESS } from "@/lib/web-address";
import { saveSeasonDates } from "./[season]/settings/actions";

type Admin = Awaited<ReturnType<typeof requireLeagueAdmin>>;
type Result = { error?: string };

const dates = (fd: FormData) => {
  const s = cleanDate(text(fd, "starts_on"));
  const e = cleanDate(text(fd, "ends_on"));
  if (s === null || e === null) return { error: "Enter dates as year-month-day." };
  if (s && e && e < s) return { error: "The season can't end before it starts." };
  return { starts_on: s || null, ends_on: e || null };
};
const validName = (n: string) => (!n ? "Enter a name." : n.length > 100 ? "That name is too long." : null);

export async function createSeason(leagueId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  const name = text(fd, "name");
  const bad = validName(name);
  if (bad) return { error: bad };
  const seasonSlug = slugify(text(fd, "season_slug") || name);
  if (!seasonSlug) return { error: "Use letters or numbers in the address." };
  if (RESERVED_SEASON_SLUGS.has(seasonSlug)) return { error: `"${seasonSlug}" is kept for the site. Pick another address.` };
  const d = dates(fd);
  if ("error" in d) return d;
  const ask = await askBeforeReuse(supabase, org.id, seasonSlug, { kind: "season", league }, fd);
  if (ask) return ask;

  const values = { p_league: league.id, p_name: name, p_slug: seasonSlug, p_starts_on: d.starts_on, p_ends_on: d.ends_on };
  const from = text(fd, "from");
  const source = from ? await seasonSource(supabase, league, from) : null;
  if (source && "error" in source) return source;
  const { data, error } = source
    ? await supabase.rpc("create_season_from", { ...values, p_from: from, p_playoffs: source.playoffs })
    : await supabase.rpc("create_season", values);
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  if (error) {
    return {
      error: error.code === "23505" ? "That address is already taken in this league or organization." : "Couldn't create the season.",
    };
  }
  await logAdminAction(league, user, "season_created", { detail: { season_id: data, name } });
  // With a start date the copied game days make the nights now. If that fails, its Dates box still has them to save.
  if (source?.weekdays.length && d.starts_on) {
    const weeks = d.ends_on ? weeksUntil(d.starts_on, d.ends_on, source.weekdays) : source.regular_weeks;
    if (weeks) await saveSeasonDates(data as string, { starts_on: d.starts_on, weeks, weekdays: source.weekdays, blackouts: [] });
  }
  redirect(`${leagueAdminPath(org.slug, league.slug)}/seasons/${seasonSlug}`);
}

/** Saves a season template. Fields: name, from (a season or template to copy; empty = the league's settings). */
export async function createSeasonTemplate(leagueId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  const name = text(fd, "name");
  const bad = validName(name);
  if (bad) return { error: bad };
  const from = text(fd, "from");
  const source = from ? await seasonSource(supabase, league, from) : null;
  if (source && "error" in source) return source;
  const { data: slug, error } = await supabase.rpc("create_season_template", {
    p_league: league.id,
    p_name: name,
    p_from: source?.seasonId ?? null,
    p_playoffs: source?.playoffs ?? null,
  });
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  if (error) return { error: "Couldn't create the template." };
  await logAdminAction(league, user, "season_template_saved", { detail: { name } });
  redirect(`${leagueAdminPath(org.slug, league.slug)}/seasons/${slug}`);
}

/** Changes a season's web address; the old one keeps leading here. Field: slug. */
export async function saveSeasonAddress(leagueId: string, seasonId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!(await seasonInLeague(supabase, league.id, seasonId))) return { error: "That season isn't in this league." };
  const slug = slugify(text(fd, "slug"));
  if (!slug) return { error: "Use letters or numbers in the address." };
  if (slug.length > MAX_ADDRESS) return { error: "That address is too long." };
  if (RESERVED_SEASON_SLUGS.has(slug)) return { error: `"${slug}" is kept for the site. Pick another address.` };
  const ask = await askBeforeReuse(supabase, org.id, slug, { kind: "season", id: seasonId, league }, fd);
  if (ask) return ask;
  const { error } = await supabase.rpc("set_season_address", { p_season: seasonId, p_slug: slug });
  if (error)
    return { error: error.code === "23505" ? `"${slug}" is taken, or a season or old link uses it.` : "Couldn't change the address." };
  await logAdminAction(league, user, "season_address_changed", { detail: { season_id: seasonId, slug } });
  redirect(`${leagueAdminPath(org.slug, league.slug)}/seasons/${slug}/settings`);
}

export async function saveSeason(leagueId: string, seasonId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!(await seasonInLeague(supabase, league.id, seasonId))) return { error: "That season isn't in this league." };
  const name = text(fd, "name");
  const bad = validName(name);
  if (bad) return { error: bad };
  const d = dates(fd);
  if ("error" in d) return d;
  const { error } = await supabase
    .from("seasons")
    .update({ name, starts_on: d.starts_on, ends_on: d.ends_on })
    .eq("id", seasonId)
    .eq("league_id", league.id);
  if (error) return { error: "Couldn't save the season." };
  await supabase.from("events").update({ name }).eq("season_id", seasonId);
  await logAdminAction(league, user, "season_saved", { detail: { season_id: seasonId } });
  refresh();
  return { message: "Saved." };
}

/** The season's league, read through row-level security (a stranger sees nothing), then the usual admin check on that league. */
async function adminOfSeason(seasonId: string) {
  if (!isUuid(seasonId)) return null;
  const { data } = await (await createClient()).from("seasons").select("league_id").eq("id", seasonId).maybeSingle<{ league_id: string }>();
  return data ? requireLeagueAdmin(data.league_id) : null;
}

/** The lock button: a private season is hidden from everyone but league admins. */
export async function setSeasonPrivate(seasonId: string, isPrivate: boolean): Promise<Result> {
  const admin = await adminOfSeason(seasonId);
  if (!admin || typeof isPrivate !== "boolean") return { error: "That season isn't available." };
  const { error } = await admin.supabase
    .from("seasons")
    .update({ is_private: isPrivate })
    .eq("id", seasonId)
    .eq("league_id", admin.league.id);
  if (error) return { error: "Couldn't save that." };
  refresh();
  await logAdminAction(admin.league, admin.user, "season_visibility", { detail: { season_id: seasonId, is_private: isPrivate } });
  return {};
}

/** Past seasons are archived ones. Unarchiving keeps the season out of the automatic archive until an admin archives it again. */
export async function setSeasonArchived(seasonId: string, archived: boolean): Promise<Result> {
  const admin = await adminOfSeason(seasonId);
  if (!admin || typeof archived !== "boolean") return { error: "That season isn't available." };
  const { error } = await admin.supabase.rpc("set_season_archived", { p_season: seasonId, p_archived: archived });
  if (error) return { error: "Couldn't update the season." };
  refresh();
  await logAdminAction(admin.league, admin.user, "season_archived", { detail: { season_id: seasonId, archived } });
  return {};
}

/** A past (archived) season goes with its results once its name is `typed`; an active one only while it has no results. */
export async function deleteSeason(leagueId: string, seasonId: string, typed?: string): Promise<Result> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const season = await seasonInLeague(supabase, league.id, seasonId);
  if (!season) return { error: "That season isn't in this league." };
  // A failed lookup must never read as "no results": that would delete a season with scores
  const { data: state, error: stateError } = await supabase.from("seasons").select("*").eq("id", seasonId).maybeSingle();
  const { data: ev, error: evError } = await supabase.from("events").select("id").eq("season_id", seasonId).maybeSingle();
  if (stateError || evError || !state) return { error: "Couldn't delete the season." };
  if (state.archived_at) {
    if (typeof typed !== "string" || !typedNameMatches(typed, season.name)) return { error: "Type the season's name to delete it." };
  } else if (ev) {
    const { count, error: countError } = await supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("event_id", ev.id)
      .neq("result_status", "none");
    if (countError) return { error: "Couldn't delete the season." };
    if (count) return { error: "This season has games with results, so it can't be deleted. Archive it first." };
  }
  const { error } = await supabase.from("seasons").delete().eq("id", seasonId).eq("league_id", league.id);
  if (error) return { error: "Couldn't delete the season." };
  await logAdminAction(league, user, state.is_template ? "season_template_deleted" : "season_deleted", { detail: { name: season.name } });
  refresh(); // no redirect: this runs when the Undo bar goes away, and the admin may be on another page by then
  return {};
}

// ---------------------------------------------------------------------------------------------- teams

const dupe = (e: { code?: string }) => (e.code === "23505" ? "There's already a team with that name." : "Couldn't save the team.");

export async function addTeam(leagueId: string, seasonId: string, _: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireLeagueAdmin(leagueId);
  const { league, supabase, user } = admin;
  if (!(await seasonInLeague(supabase, league.id, seasonId))) return { error: "That season isn't in this league." };
  const name = text(fd, "name");
  const bad = validName(name);
  if (bad) return { error: bad };
  const { count } = await supabase.from("teams").select("id", { count: "exact", head: true }).eq("season_id", seasonId);
  const { error } = await supabase.from("teams").insert({ season_id: seasonId, name, sort_order: (count ?? 0) + 1 });
  if (error) return { error: dupe(error) };
  await logAdminAction(league, user, "team_changed", { detail: { season_id: seasonId, added: name } });
  refresh();
  return { message: "Added." };
}

export async function saveTeam(leagueId: string, teamId: string, _: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireLeagueAdmin(leagueId);
  const { league, supabase, user } = admin;
  const team = await teamInLeague(supabase, league.id, teamId);
  if (!team) return { error: "That team isn't in this league." };
  const name = text(fd, "name");
  const bad = validName(name);
  if (bad) return { error: bad };
  // Enter saves a hex code as it was typed, without the #, say
  const typed = text(fd, "color");
  const color = hexColor(typed);
  if (typed && !color) return { error: "Pick a color like #1a73e8." };
  const { error } = await supabase.from("teams").update({ name, color }).eq("id", teamId);
  if (error) return { error: dupe(error) };
  await logAdminAction(league, user, "team_changed", { detail: { team_id: teamId } });
  refresh();
  return { message: "Saved." };
}

export async function deleteTeam(leagueId: string, teamId: string): Promise<Result> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const team = await teamInLeague(supabase, league.id, teamId);
  if (!team) return { error: "That team isn't in this league." };
  const { count } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`);
  if (count) return { error: "This team has games on the schedule. Rebuild the schedule without it first." };
  const { error } = await supabase.from("teams").delete().eq("id", teamId);
  if (error) return { error: "Couldn't delete the team." };
  await logAdminAction(league, user, "team_changed", { detail: { removed: team.name } });
  refresh();
  return {};
}

// ---------------------------------------------------------------------------------------------- divisions

/** Saves the season's divisions, in order (save_divisions). `on` needs two or more. */
export async function saveDivisions(
  leagueId: string,
  seasonId: string,
  input: { on: boolean; counts: boolean; divisions: { id?: string; name: string }[]; deleted: string[] },
): Promise<{ error: string } | { divisions: { id: string; name: string }[] }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!(await seasonInLeague(supabase, league.id, seasonId))) return { error: "That season isn't in this league." };
  const list = input?.divisions;
  if (
    typeof input?.on !== "boolean" ||
    typeof input.counts !== "boolean" ||
    !Array.isArray(list) ||
    !list.every((d) => typeof d?.name === "string" && (d.id === undefined || isUuid(d.id))) ||
    !Array.isArray(input.deleted) ||
    !input.deleted.every(isUuid)
  )
    return { error: "Couldn't save the divisions." };
  const { data, error } = await supabase.rpc("save_divisions", {
    p_season: seasonId,
    p_on: input.on,
    p_counts: input.counts,
    p_divisions: list.map((d) => ({ id: d.id, name: d.name })),
    p_deleted: input.deleted,
  });
  if (error?.code === "PGRST202") return { error: "Almost ready: try again in a minute." };
  if (error)
    return { error: ["22023", "55000"].includes(error.code) ? `${error.message.replace(/\.$/, "")}.` : "Couldn't save the divisions." };
  await logAdminAction(league, user, "divisions_changed", { detail: { season_id: seasonId, on: input.on, divisions: list.length } });
  refresh();
  return { divisions: data as { id: string; name: string }[] };
}

/**
 * Puts a team in a division (null: none). One with results asks first (`confirm`): they count in the new division's
 * standings. `warning`: its scheduled games were made for the old one.
 */
export async function setTeamDivision(
  leagueId: string,
  teamId: string,
  divisionId: string | null,
  confirmed = false,
): Promise<{ error?: string; confirm?: string; warning?: string }> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  const team = await teamInLeague(supabase, league.id, teamId);
  if (!team || (divisionId !== null && !isUuid(divisionId))) return { error: "That team isn't in this league." };
  const { data: now } = await supabase
    .from("teams")
    .select("division_id, seasons!inner(archived_at)")
    .eq("id", teamId)
    .maybeSingle<{ division_id: string | null; seasons: { archived_at: string | null } }>();
  if (!now) return { error: "Couldn't change the division. Try again." };
  if (now.seasons.archived_at) return { error: "Unarchive the season to change its divisions." };
  const { data: games, error: gamesError } = await supabase
    .from("matches")
    .select("result_status")
    .is("bracket_id", null)
    .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`);
  if (gamesError) return { error: "Couldn't change the division. Try again." };
  const played = games.filter((g) => g.result_status !== "none").length;
  if (played && confirmed !== true)
    return {
      confirm: `${team.name} already has ${played} ${played === 1 ? "result" : "results"}. They move with it to the new division's standings. Change it?`,
    };
  // The database checks the division is this season's
  const { error } = await supabase.from("teams").update({ division_id: divisionId }).eq("id", teamId);
  if (error) return { error: "Couldn't change the division." };
  await logAdminAction(league, user, "team_changed", { detail: { team_id: teamId } });
  refresh();
  return now.division_id && now.division_id !== divisionId && games.length > played
    ? { warning: "Its games on the schedule were made for its old division." }
    : {};
}

// ---------------------------------------------------------------------------------------------- rosters

export async function addToRoster(
  leagueId: string,
  teamId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState | { name: string; candidates: Candidate[] }> {
  const admin = await requireLeagueAdmin(leagueId);
  const { league, org, supabase, user } = admin;
  const team = await teamInLeague(supabase, league.id, teamId);
  if (!team) return { error: "That team isn't in this league." };

  let playerId = text(fd, "player_id");
  let created = false;
  if (playerId) {
    if (!(await playerInOrg(supabase, org.id, playerId))) return { error: "That player isn't in this organization." };
  } else {
    const parsed = readContact(fd, org.contact_rule);
    if ("error" in parsed) return parsed;
    const ask = samePersonCheck(parsed.contact, await allPlayers(admin.supabase, admin.org.id), text(fd, "new_person"));
    if (ask) return ask;
    const made = await createPlayer(supabase, org.id, parsed.contact);
    if ("error" in made) return made;
    playerId = made.id;
    created = true;
  }

  const { data: other } = await supabase
    .from("team_players")
    .select("team_id, teams(name)")
    .eq("season_id", team.season_id)
    .eq("player_id", playerId)
    .maybeSingle();
  if (other) {
    const t = other.teams as unknown as { name: string } | null;
    return {
      error: other.team_id === teamId ? "They're already on this team." : `They're already on ${t?.name ?? "another team"} this season.`,
    };
  }
  const { error } = await supabase.from("team_players").insert({ team_id: teamId, season_id: team.season_id, player_id: playerId });
  if (error) {
    // Don't leave the player we just made behind: a retry would make them twice
    if (created) await supabase.from("players").delete().eq("id", playerId);
    return { error: error.code === "23505" ? "They're already on a team this season." : "Couldn't add them to the team." };
  }
  await logAdminAction(league, user, "roster_changed", { detail: { team_id: teamId, added: playerId } });
  refresh();
  return { message: "Added." };
}

export async function removeFromRoster(leagueId: string, teamId: string, playerId: string): Promise<Result> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!(await teamInLeague(supabase, league.id, teamId))) return { error: "That team isn't in this league." };
  if (!isUuid(playerId)) return { error: "That player isn't on this team." };
  const { error } = await supabase.from("team_players").delete().eq("team_id", teamId).eq("player_id", playerId);
  if (error) return { error: "Couldn't remove them." };
  await logAdminAction(league, user, "roster_changed", { detail: { team_id: teamId, removed: playerId } });
  refresh();
  return {};
}

export async function setCaptain(leagueId: string, teamId: string, playerId: string, captain: boolean): Promise<Result> {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!(await teamInLeague(supabase, league.id, teamId))) return { error: "That team isn't in this league." };
  if (!isUuid(playerId)) return { error: "That player isn't on this team." };
  const { data, error } = await supabase
    .from("team_players")
    .update({ is_captain: captain === true })
    .eq("team_id", teamId)
    .eq("player_id", playerId)
    .select("player_id");
  if (error) return { error: "Couldn't change the captain." };
  if (!data?.length) return { error: "They're not on this team." };
  await logAdminAction(league, user, "roster_changed", { detail: { team_id: teamId, captain: playerId, on: captain === true } });
  refresh();
  return {};
}

// ---------------------------------------------------------------------------------------------- CSV import

const MAX_CSV = 500_000;

/**
 * Parses the CSV and links each row to an organization player: by exact name, else by the admin's answer. Used by both
 * the preview and the import itself.
 */
async function readImport(
  admin: Admin,
  seasonId: string,
  csv: string,
  answers: ImportAnswers,
): Promise<TeamImportPreview | { error: string }> {
  const { league, supabase } = admin;
  if (!(await seasonInLeague(supabase, league.id, seasonId))) return { error: "That season isn't in this league." };
  if (typeof csv !== "string" || csv.length > MAX_CSV) return { error: "That file is too big." };
  const [{ count: divisions }, { data: placed }] = await Promise.all([
    supabase.from("divisions").select("id", { count: "exact", head: true }).eq("season_id", seasonId),
    supabase.from("teams").select("name").eq("season_id", seasonId).not("division_id", "is", null).returns<{ name: string }[]>(),
  ]);
  const parsed = parseTeamCsv(csv, (divisions ?? 0) >= 2 ? (placed ?? []).map((t) => t.name) : undefined);
  const known = await allPlayers(admin.supabase, admin.org.id);
  // Going on without them would make everyone in the file a new player
  if (!known) return { error: "Couldn't load your players. Try again." };

  const out: TeamImportPreview = {
    teams: parsed.teams.map((t) => ({
      name: t.name,
      division: t.division,
      players: t.players.map((p) => {
        const { sure, candidates } = linkPlayer(p, known);
        const answer = answers?.[p.line];
        const answered = answer === "new" || candidates.some((c) => c.player_id === answer) ? answer : null;
        return {
          line: p.line,
          first_name: p.firstName,
          last_name: p.lastName,
          captain: p.captain,
          candidates,
          choice: answered ?? sure ?? (candidates.length ? null : "new"),
        };
      }),
    })),
    errors: [...parsed.errors],
    warnings: [...parsed.warnings],
  };

  // The same existing player twice in the file, or already on a team this season, can't be saved
  const { data: rostered } = await supabase.from("team_players").select("player_id, teams(name)").eq("season_id", seasonId);
  const onTeam = new Map(
    (rostered ?? []).map((r) => [r.player_id as string, (r.teams as unknown as { name: string } | null)?.name ?? "a team"]),
  );
  const seen = new Map<string, string>();
  for (const t of out.teams) {
    for (const p of t.players) {
      const pick = p.candidates.find((c) => c.player_id === p.choice);
      if (!pick) continue;
      const id = pick.player_id;
      const there = onTeam.get(id);
      if (there && there.toLowerCase() !== t.name.toLowerCase()) {
        out.errors.push({ line: p.line, message: `${pick.name} is already on ${there} this season.` });
      }
      const first = seen.get(id);
      if (first && first.toLowerCase() !== t.name.toLowerCase()) {
        out.errors.push({ line: p.line, message: `${pick.name} is on both ${first} and ${t.name}.` });
      }
      seen.set(id, t.name);
    }
  }
  return out;
}

export async function previewTeamImport(
  leagueId: string,
  seasonId: string,
  csv: string,
  answers: ImportAnswers,
): Promise<TeamImportPreview> {
  const admin = await requireLeagueAdmin(leagueId);
  const r = await readImport(admin, seasonId, csv, answers);
  return "error" in r ? { teams: [], errors: [{ line: 1, message: r.error }], warnings: [] } : r;
}

export async function importTeams(leagueId: string, seasonId: string, csv: string, answers: ImportAnswers): Promise<Result> {
  const admin = await requireLeagueAdmin(leagueId);
  const { league, org, supabase, user } = admin;
  const season = await seasonInLeague(supabase, league.id, seasonId);
  const r = await readImport(admin, seasonId, csv, answers);
  if ("error" in r) return r;
  if (r.errors.length) return { error: `Fix ${r.errors.length === 1 ? "the problem" : "the problems"} in the file first.` };
  if (!r.teams.length) return { error: "There are no teams in the file." };
  if (r.teams.some((t) => t.players.some((p) => !p.choice))) return { error: "Say who each highlighted player is first." };

  const { data, error } = await supabase.rpc("import_teams", {
    p_season: seasonId,
    p_teams: r.teams.map((t) => ({
      name: t.name,
      division: t.division,
      players: t.players.map((p) => ({
        player_id: p.choice === "new" ? null : p.choice,
        first_name: p.first_name,
        last_name: p.last_name,
        captain: p.captain,
      })),
    })),
  });
  if (error) return { error: ["23505", "22023", "23503"].includes(error.code) ? error.message : "Couldn't import the teams." };
  await logAdminAction(league, user, "teams_imported", { detail: { season_id: seasonId, teams: r.teams.length, players: data } });
  redirect(`${leagueAdminPath(org.slug, league.slug)}/seasons/${season!.slug}/teams`); // shows who still needs contact info
}
