import "server-only";
import type { User } from "@supabase/supabase-js";
import { soleOwnerOf } from "./accounts";
import { isSiteAdmin } from "./site-admin";
import { createAdminClient } from "./supabase/server";

/** What stops this account from being deleted: leagues it's the only owner of, or being a site admin. */
export async function deleteAccountStatus(user: User): Promise<{ siteAdmin: boolean; soleOwner: { name: string; slug: string }[] }> {
  const db = createAdminClient();
  const { data: mine } = await db
    .from("league_admins")
    .select("league_id")
    .eq("user_id", user.id)
    .eq("role", "owner")
    .returns<{ league_id: string }[]>();
  const leagueIds = (mine ?? []).map((m) => m.league_id);
  if (!leagueIds.length) return { siteAdmin: await isSiteAdmin(user), soleOwner: [] };
  const [{ data: owners }, { data: leagues }, siteAdmin] = await Promise.all([
    db
      .from("league_admins")
      .select("league_id, user_id")
      .eq("role", "owner")
      .in("league_id", leagueIds)
      .returns<{ league_id: string; user_id: string }[]>(),
    db.from("leagues").select("id, name, slug").in("id", leagueIds).returns<{ id: string; name: string; slug: string }[]>(),
    isSiteAdmin(user),
  ]);
  const only = new Set(soleOwnerOf(user.id, owners ?? []));
  return {
    siteAdmin,
    soleOwner: (leagues ?? [])
      .filter((l) => only.has(l.id))
      .map((l) => ({ name: l.name, slug: l.slug }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
