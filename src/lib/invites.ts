import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "./supabase/server";

/**
 * Turns any pending league and organization invites for this user's email into admin access.
 * Runs on every login path, so an invite works whether they click the email,
 * log in with a magic link or password, or sign up fresh with that address.
 */
export async function claimInvites(user: User | null): Promise<void> {
  // An unconfirmed address could belong to anyone who typed it at sign-up
  if (!user?.email || !user.email_confirmed_at) return;
  const db = createAdminClient();
  const [{ data: invites }, { data: orgInvites }] = await Promise.all([
    db.from("league_invites").select("league_id, role").eq("email", user.email).returns<{ league_id: string; role: "owner" | "admin" }[]>(),
    db.from("org_invites").select("org_id, role").eq("email", user.email).returns<{ org_id: string; role: "owner" | "admin" }[]>(),
  ]);
  if (orgInvites?.length) {
    await db.from("org_admins").upsert(
      orgInvites.map((i) => ({ org_id: i.org_id, user_id: user.id, role: i.role })),
      { onConflict: "org_id,user_id", ignoreDuplicates: true },
    );
    await db.from("org_invites").delete().eq("email", user.email);
  }
  if (!invites?.length) return;

  await db.from("league_admins").upsert(
    invites.map((i) => ({ league_id: i.league_id, user_id: user.id, role: i.role })),
    { onConflict: "league_id,user_id", ignoreDuplicates: true },
  );
  await db.from("league_invites").delete().eq("email", user.email);
}
