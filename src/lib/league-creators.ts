import "server-only";
import type { User } from "@supabase/supabase-js";
import { isSiteAdmin } from "./site-admin";
import { createAdminClient } from "./supabase/server";

/**
 * Invite-only beta: site admins and people approved from an access request (league_creators, read as "may create
 * organizations"). Each approval is good for one organization (createOrganization spends it).
 */
export async function canCreateOrganization(user: User | null): Promise<boolean> {
  if (!user?.email) return false;
  if (await isSiteAdmin(user)) return true;
  const db = createAdminClient();
  const { count } = await db.from("league_creators").select("email", { count: "exact", head: true }).eq("email", user.email.toLowerCase());
  return !!count;
}
