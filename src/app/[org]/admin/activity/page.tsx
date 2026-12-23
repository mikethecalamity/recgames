import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { accountFullName } from "@/lib/account-name";
import { ACTIVITY_KINDS } from "@/lib/activity";
import { activityDetail, groupLines, groupRows } from "@/lib/activity-lines";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { createAdminClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Activity" };

const PAGE_SIZE = 100;

interface Row {
  id: number;
  at: string;
  action: string;
  detail: Record<string, unknown>;
  user_id: string | null;
  league_id: string;
  events: { seasons: { name: string } | null } | null;
}

export default function ActivityPage({ params, searchParams }: PageProps<"/[org]/admin/activity">) {
  return (
    <Suspense fallback={<Page title="Activity">Loading…</Page>}>
      <Activity params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Activity({ params, searchParams }: Pick<PageProps<"/[org]/admin/activity">, "params" | "searchParams">) {
  const { org: slug } = await params;
  const { league: only, page: rawPage } = await searchParams;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgStaff(found.id);
  const { data: leagues } = await supabase
    .from("leagues")
    .select("id, slug, name, is_main, timezone")
    .eq("org_id", org.id)
    .returns<{ id: string; slug: string; name: string; is_main: boolean; timezone: string }[]>();
  const league = leagues?.find((l) => l.slug === only);
  const page = Math.max(1, Math.floor(Number(rawPage)) || 1);
  // Row-level security leaves out the leagues (and organization events) this admin can't see
  const { data, count, error } = await supabase
    .from("activity_log")
    .select("id, at, action, detail, user_id, league_id, events(seasons(name))", { count: "exact" })
    .in("league_id", league ? [league.id] : (leagues ?? []).map((l) => l.id))
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
    .returns<Row[]>();
  const rows = data ?? [];
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
  const names = await loadNames(supabase, rows);
  const timeZone = (league ?? leagues?.[0])?.timezone ?? "America/New_York";
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
  const link = (n: number, label: string) => (
    <Link
      href={{ query: { ...(league ? { league: league.slug } : {}), ...(n > 1 ? { page: n } : {}) } }}
      className="rounded-lg px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800"
    >
      {label}
    </Link>
  );

  return (
    <Page
      title="Activity"
      back={
        league && org.multiple_leagues
          ? { href: leagueAdminPath(org.slug, league.slug), label: league.name }
          : { href: `/${org.slug}/admin`, label: org.name }
      }
    >
      <p className="-mt-2 text-sm text-neutral-500">What admins changed, newest first.</p>
      {error ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">Couldn&apos;t load the activity. Reload to try again.</p>
      ) : rows.length === 0 ? (
        <p className="text-neutral-500">Nothing yet. Changes show up here.</p>
      ) : (
        <Card>
          <ul className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
            {groupRows(rows).map((g) => {
              const r = g.rows[0];
              const many = g.rows.length > 1;
              const season = r.events?.seasons?.name ?? (many && names.seasons.get(String(r.detail.season_id ?? r.detail.season)));
              const kind = r.action === "admin_login" ? "signed in" : (ACTIVITY_KINDS[r.action] ?? "made a change").toLowerCase();
              const label = !many ? kind : g.settings ? "changed the settings" : `${kind} ${g.rows.length} times`;
              const what = [season, !many && activityDetail(r, names)].filter(Boolean).join(" · ");
              return (
                <li key={r.id} className="space-y-0.5 py-2 first:pt-0 last:pb-0">
                  <p className="break-words">
                    {/* No login: entered from a captain's or ref's link */}
                    <span className="font-medium">{r.user_id ? (names.admins.get(r.user_id) ?? "An admin") : "Captain or ref"}</span>{" "}
                    <span className="text-neutral-600 dark:text-neutral-300">
                      {label}
                      {what && `: ${what}`}
                    </span>
                  </p>
                  <time dateTime={r.at} className="block text-xs text-neutral-500">
                    {when.format(new Date(r.at))}
                  </time>
                  {many && (
                    <details>
                      <summary className="cursor-pointer text-xs font-medium text-emerald-700 dark:text-emerald-400">What changed</summary>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-neutral-600 dark:text-neutral-300">
                        {groupLines(g.rows, names, ACTIVITY_KINDS).map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between text-sm text-neutral-500">
          {page > 1 ? link(page - 1, "‹ Newer") : <span />}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? link(page + 1, "Older ›") : <span />}
        </div>
      )}
    </Page>
  );
}

/** Names for the ids a page of rows mentions */
async function loadNames(supabase: Awaited<ReturnType<typeof requireOrgStaff>>["supabase"], rows: Row[]) {
  const ids = (...values: unknown[]) => [...new Set(values.filter((v): v is string => typeof v === "string" && v.length > 0))];
  const users = ids(...rows.map((r) => r.user_id), ...rows.map((r) => r.detail.user_id));
  const players = ids(...rows.map((r) => r.detail.player_id));
  const seasons = ids(...rows.map((r) => r.detail.season_id), ...rows.map((r) => r.detail.season));
  // Names on admins' logins live in Supabase Auth, which only the server key can read
  const auth = createAdminClient().auth.admin;
  const [admins, { data: playerRows }, { data: seasonRows }] = await Promise.all([
    Promise.all(users.map(async (id) => [id, accountFullName((await auth.getUserById(id)).data.user)] as const)),
    players.length ? supabase.from("players").select("id, first_name, last_name").in("id", players) : { data: [] },
    seasons.length ? supabase.from("seasons").select("id, name").in("id", seasons) : { data: [] },
  ]);
  return {
    admins: new Map(admins.filter((a): a is [string, string] => !!a[1])),
    players: new Map((playerRows ?? []).map((p) => [p.id as string, `${p.first_name} ${p.last_name}`.trim()])),
    seasons: new Map((seasonRows ?? []).map((s) => [s.id as string, s.name as string])),
  };
}
