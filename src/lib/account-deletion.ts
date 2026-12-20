import "server-only";
import type { User } from "@supabase/supabase-js";
import { soleOwnerOf } from "./accounts";
import { isSiteAdmin } from "./site-admin";
import { createAdminClient } from "./supabase/server";

/** What stops this account from being deleted: organizations and leagues it's the only owner of, or being a site admin. */
export async function deleteAccountStatus(user: User): Promise<{ siteAdmin: boolean; soleOwner: { name: string; href: string }[] }> {
  const db = createAdminClient();
  const { data: mine } = await db
    .from("league_admins")
    .select("league_id")
    .eq("user_id", user.id)
    .eq("role", "owner")
    .returns<{ league_id: string }[]>();
  const leagueIds = (mine ?? []).map((m) => m.league_id);
  const orgOnly = await soleOrgOwnerships(user.id);
  if (!leagueIds.length) return { siteAdmin: await isSiteAdmin(user), soleOwner: orgOnly };
  const [{ data: owners }, { data: leagues }, siteAdmin] = await Promise.all([
    db
      .from("league_admins")
      .select("league_id, user_id")
      .eq("role", "owner")
      .in("league_id", leagueIds)
      .returns<{ league_id: string; user_id: string }[]>(),
    db
      .from("leagues")
      .select("id, name, slug, org:organizations(slug)")
      .in("id", leagueIds)
      .returns<{ id: string; name: string; slug: string; org: { slug: string } | null }[]>(),
    isSiteAdmin(user),
  ]);
  const only = new Set(soleOwnerOf(user.id, owners ?? []));
  return {
    siteAdmin,
    soleOwner: [
      ...(leagues ?? [])
        .filter((l) => only.has(l.id))
        .map((l) => ({ name: l.name, href: `/${l.org?.slug}/admin/leagues/${l.slug}/admins` })),
      ...orgOnly,
    ].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Organizations this account is the only owner of. */
async function soleOrgOwnerships(userId: string): Promise<{ name: string; href: string }[]> {
  const db = createAdminClient();
  const { data: mine } = await db
    .from("org_admins")
    .select("org_id")
    .eq("user_id", userId)
    .eq("role", "owner")
    .returns<{ org_id: string }[]>();
  const ids = (mine ?? []).map((m) => m.org_id);
  if (!ids.length) return [];
  const [{ data: owners }, { data: orgs }] = await Promise.all([
    db.from("org_admins").select("org_id, user_id").eq("role", "owner").in("org_id", ids).returns<{ org_id: string; user_id: string }[]>(),
    db.from("organizations").select("id, name, slug").in("id", ids).returns<{ id: string; name: string; slug: string }[]>(),
  ]);
  const only = new Set(
    soleOwnerOf(
      userId,
      (owners ?? []).map((o) => ({ league_id: o.org_id, user_id: o.user_id })),
    ),
  );
  return (orgs ?? []).filter((o) => only.has(o.id)).map((o) => ({ name: o.name, href: `/${o.slug}/admin/admins` }));
}
