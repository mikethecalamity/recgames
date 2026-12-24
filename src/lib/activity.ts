import "server-only";
import { after } from "next/server";
import { createAdminClient } from "./supabase/server";

/**
 * Activity log: who changed what in a league. Best effort: logging never slows a request or breaks it,
 * since the write happens after the response and fails quietly.
 */
export interface ActivityEvent {
  leagueId: string;
  /** One of ACTIVITY_KINDS (stored in activity_log.action) */
  kind: string;
  userId?: string | null;
  /** Who, in words: an admin's email */
  actorLabel?: string | null;
  detail?: Record<string, unknown>;
}

/** What each kind of event is called */
export const ACTIVITY_KINDS: Record<string, string> = {
  admin_login: "Admin signed in",
  league_settings_saved: "Changed league settings",
  admin_invited: "Invited an admin",
  admin_added: "Added an admin",
  admin_invite_resent: "Re-sent an admin invite",
  admin_invite_cancelled: "Cancelled an admin invite",
  admin_role_changed: "Changed an admin's role",
  admin_removed: "Removed an admin",
  season_created: "Created a season",
  season_template_saved: "Created a season template",
  season_template_deleted: "Deleted a season template",
  league_template_saved: "Created a league template",
  league_template_deleted: "Deleted a league template",
  season_imported: "Imported a season",
  season_saved: "Changed a season",
  season_deleted: "Deleted a season",
  team_changed: "Changed a team",
  roster_changed: "Changed a roster",
  refs_changed: "Changed the refs",
  teams_imported: "Imported teams",
  player_added: "Added a player",
  player_saved: "Changed a player",
  player_edited: "Edited a player",
  player_removed: "Removed a player",
  player_photo: "Changed a player's photo",
  players_imported: "Imported players",
  players_merged: "Merged two players",
  custom_field_saved: "Saved a player info field",
  custom_field_deleted: "Deleted a player info field",
  league_template_changed: "Changed a league template",
  scorecards_sent_now: "Sent scorecards by hand",
  divisions_changed: "Changed a season's divisions",
  venue_hidden: "Hid or showed a venue",
  players_active: "Marked players active or inactive",
  org_created: "Created the organization",
  org_address_requested: "Asked for a new web address",
  org_address_changed: "Changed the organization's web address",
  league_address_changed: "Changed a league's web address",
  season_address_changed: "Changed a season's web address",
  org_settings_saved: "Changed organization settings",
  league_created: "Created a league",
  league_deleted: "Deleted a league",
  org_admin_invited: "Invited an organization admin",
  org_admin_added: "Added an organization admin",
  org_admin_invite_resent: "Re-sent an organization admin invite",
  org_admin_invite_cancelled: "Cancelled an organization admin invite",
  org_admin_role_changed: "Changed an organization admin's role",
  org_admin_removed: "Removed an organization admin",
  org_visibility: "Changed who can see the organization",
  league_visibility: "Changed who can see the league",
  season_visibility: "Changed who can see a season",
  season_archived: "Archived or restored a season",
  venue_saved: "Saved a venue",
  venue_deleted: "Deleted a venue",
  league_venues_saved: "Changed the league's default venues",
  season_overrides_saved: "Changed a season's own settings",
  season_venues_saved: "Changed a season's venues",
  season_slots_saved: "Changed a season's time slots",
  message_sent: "Messaged players",
  night_changed: "Moved or cancelled a night",
  season_dates_saved: "Changed a season's dates",
  league_playoffs_saved: "Changed the league's playoffs",
  season_playoffs_saved: "Changed a season's playoffs",
  playoff_game_moved: "Moved a playoff game",
  playoff_games_reset: "Reset playoff games to their default times",
  playoff_seeds_filled: "Filled the playoff seeds",
  playoff_seeds_cleared: "Cleared playoff seeds",
  logo_changed: "Changed a logo",
  sponsor_changed: "Changed the sponsors",
  match_periods_changed: "Changed a score by quarter or inning",
  org_about_changed: "Changed the About block",
  org_page_changed: "Changed a page",
  org_page_deleted: "Deleted a page",
  schedule_saved: "Saved a schedule",
  brackets_saved: "Set up the brackets",
  result: "Entered a result",
  result_admin: "Entered a result",
  exhibition_changed: "Changed which matches are exhibitions",
  score_dispute_decided: "Decided a score dispute",
  score_link_sent: "Emailed a score link",
  score_link_off: "Turned off a score link",
  scorecard_test_sent: "Sent themselves a test scorecard",
  site_admin_visit: "A site admin opened or changed the league",
};

export async function logActivity(e: ActivityEvent, now = false) {
  const run = async () => {
    try {
      await createAdminClient()
        .from("activity_log")
        .insert({
          league_id: e.leagueId,
          user_id: e.userId ?? null,
          action: e.kind,
          detail: { ...(e.actorLabel ? { actor: e.actorLabel } : {}), ...e.detail },
        });
    } catch {}
  };
  if (now) return run();
  try {
    after(run);
  } catch {
    await run();
  }
}

/** An admin did something on the admin pages. */
export async function logAdminAction(
  league: { id: string },
  user: { id: string; email?: string | null },
  kind: string,
  /** `now`: saved before this returns, not after the response */
  opts: { detail?: Record<string, unknown>; now?: boolean } = {},
) {
  await logActivity({ leagueId: league.id, kind, userId: user.id, actorLabel: user.email ?? null, detail: opts.detail }, opts.now);
}

/** An admin did something at the organization level. The log is per league, so it goes against its only or oldest one. */
export async function logOrgAction(
  orgId: string,
  user: { id: string; email?: string | null },
  kind: string,
  opts: { detail?: Record<string, unknown> } = {},
) {
  const run = async () => {
    try {
      const db = createAdminClient();
      const { data: main } = await db
        .from("leagues")
        .select("id")
        .eq("org_id", orgId)
        .order("is_main", { ascending: false })
        .order("created_at")
        .order("id")
        .limit(1)
        .maybeSingle<{ id: string }>();
      if (!main) return;
      await db
        .from("activity_log")
        .insert({ league_id: main.id, user_id: user.id, action: kind, detail: { actor: user.email ?? undefined, ...opts.detail } });
    } catch {}
  };
  try {
    after(run);
  } catch {
    await run();
  }
}
