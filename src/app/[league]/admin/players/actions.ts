"use server";

import { refresh } from "next/cache";
import { logAdminAction } from "@/lib/activity";
import { requireLeagueAdmin } from "@/lib/auth";
import { createPlayer, emailOwner, playerInLeague, readContact } from "@/lib/roster";
import type { FormState } from "@/lib/types";

export async function addPlayer(slug: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, supabase, user } = await requireLeagueAdmin(slug);
  const parsed = readContact(fd);
  if ("error" in parsed) return parsed;
  const made = await createPlayer(supabase, league.id, parsed.contact);
  if ("error" in made) return made;
  await logAdminAction(league, user, "player_added", { detail: { player_id: made.id } });
  refresh();
  return { message: `Added ${parsed.contact.first_name} ${parsed.contact.last_name}`.trim() + "." };
}

export async function savePlayer(slug: string, playerId: string, _: FormState, fd: FormData): Promise<FormState> {
  const { league, supabase, user } = await requireLeagueAdmin(slug);
  if (!(await playerInLeague(supabase, league.id, playerId))) return { error: "That player isn't in this league." };
  const parsed = readContact(fd);
  if ("error" in parsed) return parsed;
  const c = parsed.contact;
  if (c.email && (await emailOwner(supabase, league.id, c.email, playerId)))
    return { error: `Someone else in this league already has the email ${c.email}.` };

  const { error } = await supabase
    .from("players")
    .update({ first_name: c.first_name, last_name: c.last_name, active: fd.get("active") === "on" })
    .eq("id", playerId)
    .eq("league_id", league.id);
  if (error) return { error: "Couldn't save the player." };
  const { error: ce } = await supabase.from("player_contacts").upsert({ player_id: playerId, email: c.email, phone: c.phone });
  if (ce)
    return {
      error: ce.code === "23505" ? `Someone else in this league already has the email ${c.email}.` : "Couldn't save their contact info.",
    };
  await logAdminAction(league, user, "player_saved", { detail: { player_id: playerId } });
  refresh();
  return { message: "Saved." };
}
