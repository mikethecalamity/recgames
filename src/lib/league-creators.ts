import "server-only";
import type { User } from "@supabase/supabase-js";
import { isSiteAdmin } from "./site-admin";
import { createAdminClient } from "./supabase/server";

/**
 * Invite-only beta: site admins, people approved from an access request (league_creators, read as "may create
 * organizations"), and anyone who already owns an organization can create organizations.
 */
export async function canCreateOrganization(user: User | null): Promise<boolean> {
  if (!user?.email) return false;
  if (await isSiteAdmin(user)) return true;
  const db = createAdminClient();
  const [{ count: approved }, { count: owns }] = await Promise.all([
    db.from("league_creators").select("email", { count: "exact", head: true }).eq("email", user.email.toLowerCase()),
    db.from("org_admins").select("org_id", { count: "exact", head: true }).eq("user_id", user.id).eq("role", "owner"),
  ]);
  return !!approved || !!owns;
}
