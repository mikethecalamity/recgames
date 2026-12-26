import Link from "next/link";
import { Suspense } from "react";
import { LogoMark } from "@/components/logo";
import { Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { accountName } from "@/lib/account-name";
import { redirect } from "next/navigation";
import { claimInvites } from "@/lib/invites";
import { isListedSiteAdmin, openMessageCount } from "@/lib/site-admin";
import { createClient } from "@/lib/supabase/server";
import type { AdminRole, League, Organization } from "@/lib/types";
import { Tile } from "../[org]/admin/seasons-card";
import { CreateOrganization } from "./create-organization";
import { signOut } from "./actions";
import { canCreateOrganization } from "@/lib/league-creators";
import { leagueAdminPath } from "@/lib/organizations";

export const metadata = { title: "Organizations" };

type Seasons = { archived_at: string | null; is_template?: boolean }[];

/** "No active seasons", "2 active seasons" */
function seasonSummary(seasons: Seasons): string {
  const active = seasons.filter((s) => !s.archived_at && !s.is_template).length;
  return active ? `${active} active season${active === 1 ? "" : "s"}` : "No active seasons";
}

export default function AdminHome() {
  return (
    <Page title="Your organizations">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Leagues />
      </Suspense>
    </Page>
  );
}

async function Leagues() {
  const user = await requireUser();
  await claimInvites(user); // invited while already logged in
  // The Site admin link shows even when they must log in again (it asks then)
  const siteAdmin = await isListedSiteAdmin(user);
  const openMessages = siteAdmin ? await openMessageCount() : 0;
  const supabase = await createClient();
  const [{ data: orgRows }, { data: leagueRows }] = await Promise.all([
    supabase
      .from("org_admins")
      .select("role, organizations(*, leagues(seasons(*)))")
      .eq("user_id", user.id)
      .returns<{ role: AdminRole; organizations: Organization & { leagues: { seasons: Seasons }[] } }[]>(),
    supabase
      .from("league_admins")
      .select("leagues(*, org:organizations(slug, name, logo_path), seasons(*))")
      .eq("user_id", user.id)
      .returns<{ leagues: (League & { org: { slug: string; name: string; logo_path: string | null }; seasons: Seasons }) | null }[]>(),
  ]);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  const orgs = (orgRows ?? [])
    .filter((r) => r.organizations)
    .map((r) => r.organizations)
    .sort(byName);
  // Leagues they admin in organizations they don't admin, grouped by organization
  const orgIds = new Set(orgs.map((o) => o.id));
  const leagueGroups = new Map<
    string,
    { name: string; leagues: (League & { orgSlug: string; orgLogo: string | null; seasons: Seasons })[] }
  >();
  for (const r of leagueRows ?? []) {
    if (!r.leagues || orgIds.has(r.leagues.org_id)) continue;
    const g = leagueGroups.get(r.leagues.org_id) ?? { name: r.leagues.org.name, leagues: [] };
    g.leagues.push({ ...r.leagues, orgSlug: r.leagues.org.slug, orgLogo: r.leagues.org.logo_path });
    leagueGroups.set(r.leagues.org_id, g);
  }
  const groups = [...leagueGroups.values()].sort(byName);

  const canCreate = await canCreateOrganization(user);
  if (!accountName(user) && (orgs.length > 0 || groups.length > 0 || canCreate)) redirect("/account?name=1");
  const card = "flex items-center gap-3 rounded-xl border border-neutral-200 p-4 hover:border-emerald-500 dark:border-neutral-800";

  return (
    <>
      {orgs.length > 0 && (
        <ul className="space-y-2">
          {orgs.map((org) => (
            <li key={org.id}>
              <Link href={`/${org.slug}/admin`} className={card}>
                <LogoMark path={org.logo_path} name={org.name} />
                <span className="min-w-0">
                  <span className="block font-semibold">{org.name}</span>
                  <span className="block text-sm text-neutral-500">{seasonSummary(org.leagues.flatMap((l) => l.seasons))}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {groups.map((g) => (
        <section key={g.name} className="space-y-2">
          <h2 className="text-sm font-semibold text-neutral-500">{g.name}</h2>
          <ul className="space-y-2">
            {g.leagues.sort(byName).map((l) => (
              <li key={l.id}>
                <Link href={leagueAdminPath(l.orgSlug, l.slug)} className={card}>
                  <LogoMark path={l.logo_path || l.orgLogo} name={l.name} />
                  <span className="min-w-0">
                    <span className="block font-semibold">{l.name}</span>
                    <span className="block text-sm text-neutral-500">{seasonSummary(l.seasons)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {orgs.length === 0 && groups.length === 0 && <p className="text-neutral-500">You don&apos;t have any organizations yet.</p>}
      {canCreate ? (
        <CreateOrganization />
      ) : (
        <p className="text-sm text-neutral-500">
          Want to run your own league?{" "}
          <Link href="/request-access" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            Request access
          </Link>
        </p>
      )}
      <Tile title="New tournament" icon="trophy" soon>
        A one-off event with its own bracket
      </Tile>

      <form action={signOut} className="flex flex-wrap items-center justify-between gap-2 text-sm text-neutral-500">
        <span>Signed in as {user.email}</span>
        <span className="flex items-center gap-4">
          {siteAdmin && (
            <Link href="/system" className="flex items-center gap-1.5 font-medium text-violet-700 hover:underline dark:text-violet-400">
              Site admin
              {openMessages > 0 && (
                <span
                  className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
                  title={`${openMessages} open message${openMessages === 1 ? "" : "s"}`}
                >
                  {openMessages}
                </span>
              )}
            </Link>
          )}
          <Link href="/account" className="hover:underline">
            Account
          </Link>
          <button type="submit" className="underline">
            Sign out
          </button>
        </span>
      </form>
    </>
  );
}
