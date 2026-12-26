"use server";

import { notFound } from "next/navigation";
import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { logAdminAction } from "@/lib/activity";
import { requireLeagueAdmin } from "@/lib/auth";
import { refsToSend, sendRefsNow } from "@/lib/scorecards";
import { NO_SITE_URL, outboundOrigin } from "@/lib/site-url";

// Send scorecards now, on a season's dashboard. League admins only; the season has to be the league's.
async function eventOf(leagueId: string, seasonId: string) {
  const { league, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(seasonId)) notFound();
  const { data } = await supabase
    .from("events")
    .select("id")
    .eq("season_id", seasonId)
    .eq("league_id", league.id)
    .maybeSingle<{ id: string }>();
  if (!data) notFound();
  return { league, user, eventId: data.id };
}

export async function loadRefsToSend(leagueId: string, seasonId: string) {
  return refsToSend((await eventOf(leagueId, seasonId)).eventId);
}

export async function sendScorecardsNow(
  leagueId: string,
  seasonId: string,
  night: string,
  picks: { officialId: string; text: boolean; email: boolean }[],
  once = false,
) {
  const { league, user, eventId } = await eventOf(leagueId, seasonId);
  if (typeof night !== "string" || !Array.isArray(picks) || picks.length > 200 || !picks.every((p) => isUuid(p?.officialId)))
    return { error: "Couldn't send that." };
  const origin = await outboundOrigin();
  if (!origin) return { error: NO_SITE_URL };
  const r = await sendRefsNow(
    eventId,
    origin,
    night,
    picks.map((p) => ({ officialId: p.officialId, text: p.text === true, email: p.email === true })),
    once === true,
  );
  if ("sent" in r) {
    refresh();
    await logAdminAction(league, user, "scorecards_sent_now", {
      detail: { season: seasonId, night, sent: r.sent, failed: r.failed.length },
    });
  }
  return r;
}
