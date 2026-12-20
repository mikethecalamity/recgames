import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "./supabase/server";

/**
 * Turns any pending league invites for this user's email into admin access.
 * Runs on every login path, so an invite works whether they click the email,
 * log in with a magic link or password, or sign up fresh with that address.
 */
export async function claimInvites(user: User | null): Promise<void> {
  // An unconfirmed address could belong to anyone who typed it at sign-up
  if (!user?.email || !user.email_confirmed_at) return;
  const db = createAdminClient();
  const { data: invites } = await db
    .from("league_invites")
    .select("league_id, role")
    .eq("email", user.email)
    .returns<{ league_id: string; role: "owner" | "admin" }[]>();
  if (!invites?.length) return;

  await db.from("league_admins").upsert(
    invites.map((i) => ({ league_id: i.league_id, user_id: user.id, role: i.role })),
    { onConflict: "league_id,user_id", ignoreDuplicates: true },
  );
  await db.from("league_invites").delete().eq("email", user.email);
}
