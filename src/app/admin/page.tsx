import Link from "next/link";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { accountName } from "@/lib/account-name";
import { redirect } from "next/navigation";
import { claimInvites } from "@/lib/invites";
import { isListedSiteAdmin, openMessageCount } from "@/lib/site-admin";
import { createClient } from "@/lib/supabase/server";
import type { AdminRole, League } from "@/lib/types";
import { signOut } from "./actions";
import { CreateLeague } from "./create-league";
import { canCreateLeague } from "@/lib/league-creators";

export const metadata = { title: "Leagues" };

export default function AdminHome() {
  return (
    <Page title="Your leagues">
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
  const { data } = await supabase
    .from("league_admins")
    .select("role, leagues(*)")
    .eq("user_id", user.id)
    .returns<{ role: AdminRole; leagues: League }[]>();
  // Alphabetical by league name
  const leagues = (data ?? [])
    .filter((row) => row.leagues)
    .map((row) => ({ ...row.leagues, role: row.role }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  const canCreate = await canCreateLeague(user);
  if (!accountName(user) && (leagues.length > 0 || canCreate)) redirect("/account?name=1");

  return (
    <>
      {leagues.length > 0 && (
        <ul className="space-y-2">
          {leagues.map((league) => (
            <li key={league.id}>
              <Link
                href={`/${league.slug}/admin`}
                className="flex items-center gap-3 rounded-xl border border-neutral-200 p-4 hover:border-emerald-500 dark:border-neutral-800"
              >
                <span className="min-w-0">
                  <span className="block font-semibold">{league.name}</span>
                  <span className="block text-sm text-neutral-500">
                    {league.role === "owner" ? "Owner" : "Admin"}
                    {league.is_private ? " · Private" : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {leagues.length === 0 && <p className="text-neutral-500">You don&apos;t have any leagues yet.</p>}
      {canCreate ? (
        <CreateLeague />
      ) : (
        <p className="text-sm text-neutral-500">
          Want to run your own league?{" "}
          <Link href="/request-access" className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            Request access
          </Link>
        </p>
      )}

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
