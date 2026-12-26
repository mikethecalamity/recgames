import { textingStatus } from "@/lib/sms";
import { TestConnectionsButton } from "@/components/test-texting-button";
import { emailStatus } from "@/lib/email-status";
import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { requireSiteAdmin, settingsSiteAdmins } from "@/lib/site-admin";
import { createAdminClient } from "@/lib/supabase/server";
import { OrganizationsTable, type OrgRow } from "./organizations-table";
import { SiteAdmins } from "./site-admins";
import { orgAddressProblem } from "@/lib/web-address";
import { AddressRequests, type AddressRequest } from "./address-requests";
import { TOPICS } from "@/lib/contact";
import { Accounts, type AccountRow } from "./accounts";
import { deleteBlocker, leaguePlace, orgPlace } from "@/lib/accounts";
import { Beta } from "@/components/beta";
import { accountFullName } from "@/lib/account-name";

export const metadata = { title: "Site admin" };

export default function SystemPage() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Dashboard />
      </Suspense>
    </main>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

async function Dashboard() {
  const me = await requireSiteAdmin();
  const db = createAdminClient();
  const [orgs, orgAdmins, leagues, leagueAdmins, users, siteAdmins, open, log] = await Promise.all([
    db
      .from("organizations")
      .select("id, name, slug, is_private, created_at")
      .order("name")
      .returns<{ id: string; name: string; slug: string; is_private: boolean; created_at: string }[]>(),
    db.from("org_admins").select("org_id, user_id, role").returns<{ org_id: string; user_id: string; role: string }[]>(),
    // Not shown as leagues: who runs one, for the accounts below
    db
      .from("leagues")
      .select("id, name, slug, org_id, org:organizations(slug)")
      .returns<{ id: string; name: string; slug: string; org_id: string; org: { slug: string } }[]>(),
    db.from("league_admins").select("league_id, user_id, role").returns<{ league_id: string; user_id: string; role: string }[]>(),
    // shortcut: first 1000 accounts only; page through (as accountByEmail does) once the site passes that
    db.auth.admin.listUsers({ perPage: 1000 }),
    db
      .from("site_admins")
      .select("email, from_settings, added_by, created_at")
      .order("created_at")
      .returns<{ email: string; from_settings: boolean; added_by: string | null; created_at: string }[]>(),
    db
      .from("contact_messages")
      .select("id, created_at, topic, name, email, message", { count: "exact" })
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(5)
      .returns<{ id: string; created_at: string; topic: string; name: string | null; email: string; message: string }[]>(),
    db
      .from("site_admin_log")
      .select("at, email, league_name, action, path")
      .order("at", { ascending: false })
      .limit(20)
      .returns<{ at: string; email: string; league_name: string | null; action: string; path: string | null }[]>(),
  ]);

  const emailOf = new Map((users.data?.users ?? []).map((u) => [u.id, u.email ?? ""]));
  // "Jamie Rivera" for the site admin log and list, by login email (email if they haven't given a name)
  const nameByEmail = new Map((users.data?.users ?? []).map((u) => [u.email?.toLowerCase() ?? "", accountFullName(u)]));
  const personOf = (email: string) => nameByEmail.get(email.toLowerCase()) ?? email;
  const rows: OrgRow[] = (orgs.data ?? []).map((o) => ({
    id: o.id,
    name: o.name,
    slug: o.slug,
    created: o.created_at,
    owners: (orgAdmins.data ?? []).filter((a) => a.org_id === o.id && a.role === "owner").map((a) => emailOf.get(a.user_id) ?? "?"),
    isPrivate: o.is_private,
  }));
  // Organizations count like leagues: an account can't be deleted while it's the only owner of one (deleteAccount)
  const owners = new Map<string, string[]>();
  for (const [id, a] of [
    ...(leagueAdmins.data ?? []).map((a) => [a.league_id, a] as const),
    ...(orgAdmins.data ?? []).map((a) => [a.org_id, a] as const),
  ])
    if (a.role === "owner") owners.set(id, [...(owners.get(id) ?? []), a.user_id]);
  const orgNames = new Map((orgs.data ?? []).map((o) => [o.id, o.name]));
  const places = new Map([
    ...(leagues.data ?? []).map((l) => [l.id, leaguePlace(l)] as const),
    ...(orgs.data ?? []).map((o) => [o.id, orgPlace(o)] as const),
  ]);
  const orgOfLeague = new Map((leagues.data ?? []).map((l) => [l.id, l.org_id]));
  /** "BVLA (owner)", or "BVLA (league admin)" for someone who only runs leagues there */
  const runs = (user: string) => {
    const mine = new Map((orgAdmins.data ?? []).filter((a) => a.user_id === user).map((a) => [a.org_id, a.role]));
    for (const a of leagueAdmins.data ?? []) {
      const org = orgOfLeague.get(a.league_id);
      if (a.user_id === user && org && !mine.has(org)) mine.set(org, "league admin");
    }
    return [...mine].map(([org, role]) => `${orgNames.get(org) ?? "?"} (${role})`);
  };
  const siteAdminEmails = new Set([...(siteAdmins.data ?? []).map((a) => a.email.toLowerCase()), ...settingsSiteAdmins()]);
  const accounts: AccountRow[] = (users.data?.users ?? [])
    .map((u) => ({
      id: u.id,
      email: u.email ?? "",
      created: u.created_at,
      lastSignIn: u.last_sign_in_at ?? null,
      runs: runs(u.id),
      blocker: deleteBlocker({ id: u.id, email: u.email ?? "" }, { me: me.id, siteAdminEmails, owners, places }),
    }))
    .sort((a, b) => a.email.localeCompare(b.email));
  const openCount = open.count ?? 0;
  const [texting, email] = await Promise.all([textingStatus(), emailStatus()]);
  const { data: asked } = await db
    .from("address_requests")
    .select("org_id, slug, reason, requested_by, org:organizations(name, slug)")
    .order("created_at")
    .returns<{ org_id: string; slug: string; reason: string | null; requested_by: string; org: { name: string; slug: string } }[]>();
  const requests: AddressRequest[] = await Promise.all(
    (asked ?? []).map(async (r) => ({
      orgId: r.org_id,
      name: r.org.name,
      from: r.org.slug,
      to: r.slug,
      by: r.requested_by,
      reason: r.reason,
      problem: await orgAddressProblem(r.slug, r.org_id),
    })),
  );
  const topicLabel = new Map<string, string>(TOPICS.map((t) => [t.value, t.label]));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-violet-600 dark:text-violet-400">Site admin</p>
          <h1 className="text-2xl font-bold">
            RecGames
            <Beta className="text-[0.6em]" />
          </h1>
        </div>
        <Link href="/admin" className="text-sm text-neutral-500 hover:underline">
          ← Your organizations
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Organizations" value={rows.length} />
        <Stat label="Accounts" value={users.data?.users.length ?? 0} />
      </div>

      {/* Email (Resend) and texting (Twilio): each turns itself on once it connects (checked every few minutes) */}
      <div className="space-y-1 rounded-lg border border-neutral-200 px-4 py-2 text-sm dark:border-neutral-800">
        {[
          ["Email", email],
          ["Texting", texting],
        ].map(([label, st]) => {
          const s = st as { ready: boolean; reason: string };
          return (
            <p key={label as string}>
              <span
                className={`font-semibold ${s.ready ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}
              >
                {label as string}: {s.ready ? "on" : "off"}.
              </span>{" "}
              {s.reason}
            </p>
          );
        })}
        <TestConnectionsButton />
      </div>

      <Card>
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            Messages
            {openCount > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">
                {openCount}
              </span>
            )}
          </h2>
          <Link href="/system/messages" className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400">
            All messages →
          </Link>
        </div>
        {open.data?.length ? (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {open.data.map((m) => (
              <li key={m.id} className="py-2 text-sm">
                <Link href={`/system/messages#${m.id}`} className="block hover:underline">
                  <span className="font-medium">{topicLabel.get(m.topic) ?? m.topic}</span>
                  <span className="text-neutral-500">
                    {" "}
                    · {m.name || m.email} · {when(m.created_at)}
                  </span>
                  <span className="block truncate text-neutral-600 dark:text-neutral-300">{m.message}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">Nothing to deal with. 🎉</p>
        )}
      </Card>

      {requests.length > 0 && (
        <Card title="Address requests">
          <AddressRequests rows={requests} />
        </Card>
      )}

      <Card title="Organizations">
        <OrganizationsTable rows={rows} />
      </Card>

      <Card title={`Accounts (${accounts.length})`}>
        <Accounts rows={accounts} />
      </Card>

      <Card title="Site admins">
        <SiteAdmins
          me={me.email?.toLowerCase() ?? ""}
          admins={(siteAdmins.data ?? []).map((a) => ({
            ...a,
            name: nameByEmail.get(a.email) ?? null,
            from_settings: a.from_settings || settingsSiteAdmins().includes(a.email),
          }))}
        />
      </Card>

      <Card title="Site admin activity">
        <p className="-mt-2 text-sm text-neutral-500">Site admins opening or changing organizations they aren&apos;t admins of.</p>
        {log.data?.length ? (
          <ul className="space-y-1 text-sm">
            {log.data.map((l, i) => (
              <li key={i} className="flex flex-wrap gap-x-2">
                <span className="text-neutral-500">{when(l.at)}</span>
                <span>
                  {personOf(l.email)} {l.action}
                  {!/^(deleted the account|sent a password reset)/.test(l.action) && (
                    <span className="font-medium"> {l.league_name ?? "a deleted league"}</span>
                  )}
                  {l.path && <span className="text-neutral-500"> ({l.path})</span>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-neutral-500">Nothing yet.</p>
        )}
      </Card>
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <p className="text-2xl font-bold">{value}</p>
      <p className="text-sm text-neutral-500">{label}</p>
    </div>
  );
}
