import { accountFullName } from "@/lib/account-name";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { leagueAdminPath } from "@/lib/organizations";
import { adminLeague } from "../../../admin-league";
import { createAdminClient } from "@/lib/supabase/server";
import type { AdminRole } from "@/lib/types";
import { inviteAdmin } from "./actions";
import { alsoAPlayer } from "../../../admins/also-a-player";
import { AdminRowControls, InviteRowControls } from "./admin-controls";

export const metadata: Metadata = { title: "Admins" };

export default function AdminsPage({ params }: PageProps<"/[org]/admin/leagues/[league]/admins">) {
  return (
    <Suspense fallback={<Page title="Admins">Loading…</Page>}>
      <Admins params={params} />
    </Suspense>
  );
}

async function Admins({ params }: { params: PageProps<"/[org]/admin/leagues/[league]/admins">["params"] }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase, user, role } = await adminLeague(orgSlug, leagueSlug);
  const isOwner = role === "owner";

  const [{ data: rows }, { data: invites }] = await Promise.all([
    supabase.from("league_admins").select("user_id, role").eq("league_id", league.id).returns<{ user_id: string; role: AdminRole }[]>(),
    supabase
      .from("league_invites")
      .select("email, created_at")
      .eq("league_id", league.id)
      .order("created_at")
      .returns<{ email: string; created_at: string }[]>(),
  ]);
  // Emails live in Supabase Auth, which only the server key can read
  const db = createAdminClient();
  const admins = await Promise.all(
    (rows ?? []).map(async (r) => {
      const { data } = await db.auth.admin.getUserById(r.user_id);
      return { ...r, email: data.user?.email ?? "(unknown)", name: accountFullName(data.user) };
    }),
  );
  const owners = admins.filter((a) => a.role === "owner").length;
  admins.sort((a, b) => (a.role === b.role ? a.email.localeCompare(b.email) : a.role === "owner" ? -1 : 1));

  const playerLine = await alsoAPlayer(supabase, org.id, user.id);

  return (
    <Page title="Admins" back={{ href: leagueAdminPath(org.slug, league.slug), label: league.name }}>
      <p className="-mt-2 text-sm text-neutral-500">
        Admins can change settings and manage players and seasons. Owners can also add and remove admins. Anyone who also plays can link
        their player under &ldquo;Also a player&rdquo;.
      </p>

      <Card>
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {admins.map((a) => (
            <li key={a.user_id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <span className="min-w-0">
                <span className="block truncate font-medium">
                  {a.name ?? a.email}
                  {a.user_id === user.id && <span className="text-neutral-500"> (you)</span>}
                </span>
                {a.name && <span className="block truncate text-sm text-neutral-500">{a.email}</span>}
                <span
                  className={`text-xs font-semibold uppercase tracking-wide ${a.role === "owner" ? "text-amber-600 dark:text-amber-400" : "text-neutral-500"}`}
                >
                  {a.role}
                </span>
                {playerLine(a.user_id)}
              </span>
              {isOwner && (
                <AdminRowControls
                  leagueId={league.id}
                  userId={a.user_id}
                  name={a.email}
                  role={a.role}
                  isYou={a.user_id === user.id}
                  lastOwner={a.role === "owner" && owners === 1}
                />
              )}
            </li>
          ))}
        </ul>
      </Card>

      {(invites?.length ?? 0) > 0 && (
        <Card title="Invited">
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {invites!.map((i) => (
              <li key={i.email} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block truncate">{i.email}</span>
                  <span className="text-xs text-neutral-500">Joins when they log in or sign up with this email</span>
                </span>
                {isOwner && <InviteRowControls leagueId={league.id} email={i.email} />}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {isOwner && (
        <Card title="Add an admin or owner">
          <ActionForm action={inviteAdmin.bind(null, league.id)} resetOnSuccess>
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <Field
                label="Email"
                hint="Someone with a RecGames account is added right away; anyone else gets an invite. Either way they're emailed a link."
              >
                <Input name="email" type="email" autoComplete="off" required />
              </Field>
              <Field label="Role">
                <select
                  name="role"
                  defaultValue="admin"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900"
                >
                  <option value="admin">Admin</option>
                  <option value="owner">Owner</option>
                </select>
              </Field>
            </div>
            <div className="flex justify-end">
              <SubmitButton>Add</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      )}
    </Page>
  );
}
