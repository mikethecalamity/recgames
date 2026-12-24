"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { logAdminAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { clock, isDate, weekday as dayOfWeek } from "@/lib/games/dates";
import { seasonNights } from "@/lib/games/season-nights";
import { checkFormatChange } from "@/lib/format-change";
import { sportOf } from "@/lib/games/sports";
import type { FormState } from "@/lib/types";
import { testScorecard } from "@/lib/scorecards";
import { checkSeasonOverrides } from "@/lib/season-overrides";
import { NO_SITE_URL, outboundOrigin } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

// A season's own settings. League admins only: the season is looked up by id, then its league is checked with
// requireLeagueAdmin; row-level security and the database functions check it again.
type Result = { error?: string };

async function adminOfSeason(seasonId: string) {
  if (!isUuid(seasonId)) notFound();
  const { data: season } = await (await createClient())
    .from("seasons")
    .select("id, league_id")
    .eq("id", seasonId)
    .maybeSingle<{ id: string; league_id: string }>();
  if (!season) notFound();
  const admin = await requireLeagueAdmin(season.league_id);
  const { data: event } = await admin.supabase
    .from("events")
    .select("id, set_format, sets_per_match")
    .eq("season_id", season.id)
    .eq("league_id", admin.league.id)
    .maybeSingle<{ id: string; set_format: "fixed" | "best_of" | null; sets_per_match: number | null }>();
  if (!event) notFound();
  return { ...admin, season, event };
}

const fail = (e: { code?: string; message: string }, fallback: string): Result => ({ error: e.code === "22023" ? e.message : fallback });
const uuids = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 200 && v.every(isUuid) && new Set(v).size === v.length;

/** Scorecards, tiebreakers, standings columns and match format for this season. A field set to null goes back to "same as the league". */
export async function saveSeasonOverrides(seasonId: string, overrides: unknown, confirmed?: unknown): Promise<NonNullable<FormState>> {
  const { league, supabase, user, event, season } = await adminOfSeason(seasonId);
  const checked = checkSeasonOverrides(overrides, league, event);
  if ("error" in checked) return checked;
  if (!Object.keys(checked.patch).length) return {};
  const stop = await checkFormatChange(
    supabase,
    [{ id: event.id, from: event, to: { ...event, ...checked.patch } }],
    { from: league, to: league },
    sportOf(league.sport).set.toLowerCase(),
    confirmed,
  );
  if (stop) return stop;
  const { error } = await supabase.from("events").update(checked.patch).eq("id", event.id);
  if (error?.code === "PGRST204") return { error: "Almost ready: try again in a minute." };
  if (error) return { ...fail(error, "Couldn't save settings."), undo: error.code === "22023" };
  refresh();
  await logAdminAction(league, user, "season_overrides_saved", { detail: { season: season.id, changed: Object.keys(checked.patch) } });
  return {};
}

/** A template's game days (0 = Sunday … 6 = Saturday) and number of weeks. A season's come with its dates (saveSeasonDates). */
export async function saveTemplateDays(seasonId: string, input: { weeks: number; weekdays: number[] }): Promise<Result> {
  const { supabase, event } = await adminOfSeason(seasonId);
  const { data: season } = await supabase.from("seasons").select("id").eq("id", seasonId).eq("is_template", true).maybeSingle();
  if (!season) return { error: "That template isn't available." };
  if (!Number.isInteger(input?.weeks) || input.weeks < 1 || input.weeks > 52) return { error: "Enter how many weeks, 1 to 52." };
  if (!Array.isArray(input.weekdays) || !input.weekdays.every((d) => d !== null && isDay(d))) return { error: "Pick the days it plays." };
  const { error } = await supabase
    .from("events")
    .update({ regular_weeks: input.weeks, weekdays: [...new Set(input.weekdays)].sort() })
    .eq("id", event.id);
  if (error) return fail(error, "Couldn't save the days.");
  refresh();
  return {};
}

/** A made-up scorecard to the admin asking, nobody else. */
export async function sendTestScorecard(seasonId: string): Promise<{ error: string } | { sent: "text" | "email" | "both" }> {
  const { league, user, event, season } = await adminOfSeason(seasonId);
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const r = await testScorecard(event.id, user, origin);
  if ("sent" in r) await logAdminAction(league, user, "scorecard_test_sent", { detail: { season: season.id, channel: r.sent } });
  return r;
}

/** Null = every day (the season's own set); 0 (Sunday) … 6 (Saturday) = just that day. */
const isDay = (v: unknown): v is number | null => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6);

/**
 * The season's venues and the courts it uses (courts must belong to the chosen venues; a court with games stays).
 * With a weekday: only that day's; empty lists there go back to the season's.
 */
export async function setSeasonVenues(
  seasonId: string,
  input: { venueIds: string[]; courtIds: string[] },
  weekday: number | null = null,
): Promise<Result> {
  const { league, supabase, user, event, season } = await adminOfSeason(seasonId);
  if (!uuids(input?.venueIds) || !uuids(input?.courtIds) || !isDay(weekday)) return { error: "Couldn't save that." };
  const { error } = await supabase.rpc("set_event_venues", {
    p_event: event.id,
    p_venues: input.venueIds,
    p_courts: input.courtIds,
    p_weekday: weekday,
  });
  if (error) return fail(error, "Couldn't save the venues.");
  refresh();
  await logAdminAction(league, user, "season_venues_saved", {
    detail: { season: season.id, venues: input.venueIds.length, courts: input.courtIds.length, weekday },
  });
  return {};
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The season's time slots, in order: [{ starts_at: "19:00", label?, was? }]. A slot with games can't be removed. One whose
 * time changed (`was`: its saved time) takes its unplayed games along: without `move`, a slot
 * that has some comes back as `ask` for the admin to agree to, and nothing is saved.
 * With a weekday: only that day's; an empty list there goes back to the season's.
 */
export async function saveSeasonSlots(
  seasonId: string,
  slots: { starts_at: string; label?: string | null; was?: string | null }[],
  weekday: number | null = null,
  move = false,
): Promise<Result & { ask?: string }> {
  const { league, supabase, user, event, season } = await adminOfSeason(seasonId);
  if (!isDay(weekday)) return { error: "Couldn't save that." };
  if (!Array.isArray(slots) || slots.length > 20) return { error: "A season can have up to 20 time slots." };
  const clean: { starts_at: string; label: string | null; was?: string }[] = [];
  for (const s of slots) {
    const at = typeof s?.starts_at === "string" ? s.starts_at.slice(0, 5) : "";
    const label = typeof s.label === "string" ? s.label.trim() : "";
    if (!TIME.test(at) || label.length > 40) return { error: "Enter times like 19:00, and labels under 40 characters." };
    const was = typeof s.was === "string" && TIME.test(s.was) && s.was !== at ? s.was : undefined;
    clean.push({ starts_at: at, label: label || null, ...(was && { was }) });
  }
  if (new Set(clean.map((s) => s.starts_at)).size !== clean.length) return { error: "Two time slots start at the same time." };
  const changed = clean.filter((s) => s.was);
  if (changed.length && move !== true) {
    const { data: all, error } = await supabase
      .from("matches")
      .select("event_slots!inner(starts_at, weekday), event_days(plays_on)")
      .eq("event_id", event.id)
      .eq("status", "scheduled")
      .eq("result_status", "none")
      .is("bracket_id", null)
      .in(
        "event_slots.starts_at",
        changed.map((s) => s.was!),
      )
      .limit(1000)
      .returns<{ event_slots: { starts_at: string; weekday: number | null }; event_days: { plays_on: string } | null }[]>();
    if (error) return { error: "Couldn't save the time slots." };
    // The season's list, or one day's games (which may still be on the season's times)
    const data = all.filter((m) =>
      weekday === null ? m.event_slots.weekday === null : !!m.event_days && dayOfWeek(m.event_days.plays_on) === weekday,
    );
    const lines = changed.flatMap((s) => {
      const n = data.filter((m) => m.event_slots.starts_at.slice(0, 5) === s.was).length;
      return n
        ? [`${n} ${n === 1 ? "game is" : "games are"} at ${clock(s.was!)}. Move ${n === 1 ? "it" : "them"} to ${clock(s.starts_at)}?`]
        : [];
    });
    if (lines.length) return { ask: lines.join("\n") };
  }
  const { error } = await supabase.rpc("save_event_slots", { p_event: event.id, p_slots: clean, p_weekday: weekday });
  if (error) return fail(error, "Couldn't save the time slots.");
  refresh();
  await logAdminAction(league, user, "season_slots_saved", { detail: { season: season.id, slots: clean.length, weekday } });
  return {};
}

/**
 * Start, end, how often it plays and the dates it doesn't. Rebuilds the regular-season nights (blackouts stay listed,
 * with no games). A night that already has games can't be dropped; playoff nights are never touched.
 */
export async function saveSeasonDates(
  seasonId: string,
  input: { starts_on: string; weeks: number; weekdays: number[]; blackouts: string[] },
): Promise<Result> {
  const { league, supabase, user, event, season } = await adminOfSeason(seasonId);
  if (
    !Array.isArray(input?.blackouts) ||
    input.blackouts.length > 400 ||
    !input.blackouts.every((b) => typeof b === "string" && isDate(b))
  ) {
    return { error: "A day off isn't a date." };
  }
  const { data: moved, error: movedError } = await supabase
    .from("event_days")
    .select("plays_on, is_blackout, matches(id)")
    .eq("event_id", event.id)
    .eq("moved", true)
    .eq("is_playoffs", false)
    .limit(1, { referencedTable: "matches" })
    .returns<{ plays_on: string; is_blackout: boolean; matches: unknown[] }[]>();
  if (movedError) return fail(movedError, "Couldn't save the dates.");
  let nights;
  try {
    nights = seasonNights(
      input.starts_on,
      input.weeks,
      input.weekdays,
      input.blackouts,
      moved.map((d) => d.plays_on),
    );
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { error } = await supabase.rpc("save_event_nights", {
    p_event: event.id,
    p_starts: input.starts_on,
    // The season ends on its last night, which may be one Change a night moved past the pattern
    p_ends: [nights[nights.length - 1].plays_on, ...moved.filter((d) => d.matches.length).map((d) => d.plays_on)].sort().at(-1),
    p_every: 7, // shortcut: every_days is unused now that weekdays drive the nights; drop it with the old column later
    p_nights: nights,
  });
  if (error) return fail(error, "Couldn't save the dates.");
  // What the admin picked, so the page shows it again (the nights above are what the schedule uses)
  const { error: pickError } = await supabase
    .from("events")
    .update({ weekdays: [...new Set(input.weekdays)].sort(), regular_weeks: input.weeks })
    .eq("id", event.id);
  if (pickError) return fail(pickError, "Couldn't save the dates.");
  refresh();
  await logAdminAction(league, user, "season_dates_saved", { detail: { season: season.id, nights: nights.length } });
  return {};
}
