"use server";

import { refresh } from "next/cache";
import { isUuid } from "@/lib/accounts";
import { requireOrgStaff } from "@/lib/auth";

/** Links (or with "" unlinks) the signed-in admin to their own player. Row-level security allows only their own row. */
export async function setMyPlayer(orgId: string, playerId: string): Promise<{ error?: string }> {
  const { org, supabase, user } = await requireOrgStaff(orgId);
  if (playerId !== "" && !isUuid(playerId)) return { error: "Player not found." };
  const { error } = playerId
    ? await supabase.from("admin_players").upsert({ org_id: org.id, user_id: user.id, player_id: playerId })
    : await supabase.from("admin_players").delete().eq("org_id", org.id).eq("user_id", user.id);
  if (error) return { error: error.code === "23505" ? "Another admin is linked to that player." : "Couldn't save that." };
  refresh();
  return {};
}
