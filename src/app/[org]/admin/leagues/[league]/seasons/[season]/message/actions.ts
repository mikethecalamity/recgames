"use server";

import { notFound } from "next/navigation";
import { isUuid } from "@/lib/accounts";
import { logAdminAction } from "@/lib/activity";
import { requireLeagueAdmin } from "@/lib/auth";
import { MESSAGE_MAX, messageSubject, recipients } from "@/lib/games/night-change";
import { reach, tellPeople } from "@/lib/night-change";
import { seasonContext, sendData } from "@/lib/scores";

export interface Message {
  /** Null: everyone in the season */
  teamId: string | null;
  refs: boolean;
  message: string;
}

/** Emails or texts an admin's own message to a team, or the whole season. League admins only. */
export async function sendMessage(leagueId: string, eventId: string, input: Message): Promise<{ error?: string; message?: string }> {
  const { league, org, supabase, user } = await requireLeagueAdmin(leagueId);
  if (!isUuid(eventId)) notFound();
  const ctx = await seasonContext(supabase, eventId);
  if (!ctx || ctx.league.id !== league.id) notFound();
  if (ctx.archived) return { error: "Unarchive the season to message its players." };
  const message = typeof input?.message === "string" ? input.message.trim() : "";
  if (!message) return { error: "Write the message." };
  if (message.length > MESSAGE_MAX) return { error: `Keep the message under ${MESSAGE_MAX} characters.` };

  let team: { name: string } | null = null;
  // Only an explicit null means everyone, so a bad team never messages the whole league
  if (input.teamId !== null) {
    if (!isUuid(input.teamId)) return { error: "Pick who it goes to." };
    const { data } = await supabase
      .from("teams")
      .select("name")
      .eq("id", input.teamId)
      .eq("season_id", ctx.seasonId)
      .maybeSingle<{ name: string }>();
    if (!data) return { error: "That team isn't in this season any more. Reload the page." };
    team = data;
  }
  const people = await sendData(supabase, ctx);
  const ids = recipients(people, input.teamId === null ? "all" : new Set([input.teamId]), !team && input.refs === true ? "all" : new Set());
  const reachable = await reach(supabase, ctx, org.contact_rule, ids);
  if (!reachable.length) return { error: "Nobody there has contact info on file." };
  // Written first: if the answer never reaches the admin, Activity still says it went out
  await logAdminAction(league, user, "message_sent", {
    detail: { season: ctx.seasonId, name: team?.name ?? "everyone", message, people: ids.length },
    now: true,
  });
  const { told, said } = await tellPeople(ctx, ids, reachable, messageSubject(team?.name), message, null);
  return told ? { message: said } : { error: said };
}
