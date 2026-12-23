"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { logAdminAction } from "@/lib/activity";
import { isUuid } from "@/lib/accounts";
import { requireLeagueAdmin } from "@/lib/auth";
import { audience, MESSAGE_MAX, planChange, planKey, type Change } from "@/lib/games/night-change";
import { shortNight } from "@/lib/games/scorecard-send";
import { loadNights, reach, scheduleLink, tellPeople } from "@/lib/night-change";
import { seasonContext, todayIn } from "@/lib/scores";
import { NO_SITE_URL, outboundOrigin } from "@/lib/site-url";

export interface NightChange {
  nightId: string;
  change: Change;
  version: number;
  playoffs?: boolean;
  /** planKey of what the page showed */
  shown: string;
  /** Set to tell people */
  tell?: { message: string; refs: boolean };
}

const cleanChange = (c: Partial<Record<"kind" | "to", unknown>> | null): Change | null =>
  c?.kind === "move" && typeof c.to === "string"
    ? { kind: "move", to: c.to }
    : c?.kind === "shift" || c?.kind === "end" || c?.kind === "cancel"
      ? { kind: c.kind }
      : null;

/**
 * Moves or cancels a whole night, then tells the players when asked. League admins only. The plan is worked out again
 * here; change_night refuses it if the schedule changed since the page was opened, so a second tap can't send twice.
 */
export async function changeNight(leagueId: string, eventId: string, input: NightChange): Promise<{ error?: string; message?: string }> {
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(eventId)) notFound();
  const ctx = await seasonContext(supabase, eventId);
  if (!ctx || ctx.league.id !== league.id) notFound();
  if (ctx.archived) return { error: "Unarchive the season to change its schedule." };
  const change = cleanChange(input?.change);
  if (!change || !isUuid(input.nightId) || !Number.isInteger(input.version)) return { error: "Pick what to change." };
  const message = typeof input.tell?.message === "string" ? input.tell.message.trim() : "";
  if (input.tell && !message) return { error: "Write the message, or untick telling the players." };
  if (message.length > MESSAGE_MAX) return { error: `Keep the message under ${MESSAGE_MAX} characters.` };
  // Checked before anything moves
  const origin = input.tell ? await outboundOrigin() : "";
  if (origin === null) return { error: NO_SITE_URL.replace("Nothing was sent", "Nothing was changed or sent") };

  const { nights, people, version } = await loadNights(supabase, ctx);
  if (version !== input.version) return { error: "The schedule changed since this was opened. Reload the page." };
  const plan = planChange(
    nights,
    input.nightId,
    change,
    todayIn(league.timezone),
    typeof input.playoffs === "boolean" ? input.playoffs : undefined,
  );
  if ("error" in plan) return plan;
  if (planKey(plan) !== input.shown) return { error: "The season's dates changed since this was opened. Reload the page." };
  // Read before the change too: after it, nothing may stop the message
  const ids = input.tell ? audience(nights, plan, people, !!input.tell.refs) : [];
  const [reachable, link] = input.tell
    ? await Promise.all([reach(supabase, ctx, org.contact_rule, ids), scheduleLink(origin, org.slug, ctx)])
    : [[], null];

  const { data: games, error } = await supabase.rpc("change_night", {
    p_event: eventId,
    p_version: version,
    p_moves: plan.moves,
    p_skip: plan.skip,
    p_playoff_days: plan.playoffDays,
    p_cancel: plan.cancel,
  });
  if (error) return { error: error.code === "22023" || error.code === "55000" ? error.message : "Couldn't change the night. Try again." };

  const night = nights.find((n) => n.id === input.nightId)!;
  const done = change.kind === "cancel" ? "Cancelled." : "Moved.";
  let said = "";
  if (input.tell) {
    const { told, error: why } = await tellPeople(ctx, reachable, `${shortNight(night.date)} games`, message, link);
    const missed = ids.length - told.size;
    said = ` Told ${told.size} of ${ids.length} people.`;
    if (missed) said += ` ${missed} couldn't be reached${why ? ` (${why})` : ": no phone or email on file"}.`;
  }
  await logAdminAction(league, user, "night_changed", {
    detail: { season: ctx.seasonId, night: night.date, kind: change.kind, games, ...(input.tell && { message, people: ids.length }) },
  });
  refresh();
  return { message: done + said };
}
