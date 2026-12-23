import Link from "next/link";
import type { ReactNode } from "react";
import { publicLeaguePath } from "@/app/paths";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Select } from "@/components/ui";
import { NameAddress } from "@/components/web-address";
import { HideWhilePending } from "@/components/undo-later";
import { splitSeasons } from "@/lib/season-archive";
import { createSeason } from "./leagues/[league]/seasons/actions";
import { dateRange } from "./leagues/[league]/seasons/format";
import { DeleteSeasonButton } from "./leagues/[league]/seasons/[season]/season-controls";
import { ArchiveButton, VisibilityToggle } from "./privacy-buttons";
import { leagueAdminPath } from "@/lib/organizations";
import { createClient } from "@/lib/supabase/server";
import type { League, Organization } from "@/lib/types";

/** A league's seasons: active ones, then past (archived) ones 5 a page (`?past=`), with the "New season" form. */
export async function SeasonsCard({ org, league, past = 1 }: { org: Organization; league: League; past?: number }) {
  const supabase = await createClient();
  // Archives seasons that ended over a month ago; it checks admin itself
  await supabase.rpc("auto_archive_seasons", { p_league: league.id });
  const { data } = await supabase
    .from("seasons")
    .select("id, slug, name, is_private, starts_on, ends_on, archived_at")
    .eq("league_id", league.id)
    .returns<SeasonItem[]>();
  const { active, past: pastPage, page, pages } = splitSeasons(data ?? [], past);
  const all = [
    ...active,
    ...(data ?? []).filter((s) => s.archived_at).sort((a, b) => (b.starts_on ?? "").localeCompare(a.starts_on ?? "")),
  ];
  const base = leagueAdminPath(org.slug, league.slug);
  const row = (s: SeasonItem, archived: boolean) => (
    <HideWhilePending key={s.id} id={s.id}>
      <li className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
        <Link href={`${base}/seasons/${s.slug}`} className="min-w-0 flex-1">
          <span className="block truncate font-medium">{s.name}</span>
          {dateRange(s.starts_on, s.ends_on) && <span className="block text-sm text-neutral-500">{dateRange(s.starts_on, s.ends_on)}</span>}
        </Link>
        <span className="flex shrink-0 items-center">
          <VisibilityToggle seasonId={s.id} isPrivate={s.is_private} />
          <ArchiveButton seasonId={s.id} archived={archived} />
          {!archived && <DeleteSeasonButton leagueId={league.id} seasonId={s.id} name={s.name} />}
        </span>
      </li>
    </HideWhilePending>
  );
  const pageLink = (n: number, label: string) => (
    <Link href={n === 1 ? base : `${base}?past=${n}`} className="rounded-lg px-2 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800">
      {label}
    </Link>
  );
  return (
    <>
      <div>
        {/* Above the box, not in it: a finished season goes to Past seasons */}
        <div className="flex justify-end">
          <Link href={`${base}/seasons/import`} className={`px-1 py-2 ${headerLink}`}>
            + Import season
          </Link>
        </div>
        <Card>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <h2 className="mr-auto text-lg font-semibold">
              Active seasons <span className="font-normal text-neutral-500">({active.length})</span>
            </h2>
            {/* Open, the form takes its own line below the title */}
            <details id="new" className="open:order-last open:w-full">
              <summary className={`cursor-pointer list-none ${headerLink}`}>+ New season</summary>
              <ActionForm action={createSeason.bind(null, league.id)} className="mt-3 space-y-4">
                <NameAddress base={publicLeaguePath(org.slug, league)} field="season_slug" placeholder="Fall 2026" />
                {all.length > 0 && (
                  <Field
                    label="Start from"
                    hint="A season's settings, venues, times, game days and playoff brackets are copied. Teams, games and sponsors aren't."
                  >
                    <Select name="from" defaultValue="">
                      <option value="">League settings</option>
                      {all.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Starts">
                    <Input name="starts_on" type="date" />
                  </Field>
                  <Field label="Ends">
                    <Input name="ends_on" type="date" />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <SubmitButton>Create season</SubmitButton>
                </div>
              </ActionForm>
            </details>
          </div>
          {active.length ? (
            <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">{active.map((s) => row(s, false))}</ul>
          ) : (
            <p className="text-sm text-neutral-500">No active seasons.</p>
          )}
        </Card>
      </div>
      <Card>
        <h2 className="text-lg font-semibold">
          Past seasons <span className="font-normal text-neutral-500">({(data?.length ?? 0) - active.length})</span>
        </h2>
        {pastPage.length ? (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">{pastPage.map((s) => row(s, true))}</ul>
        ) : (
          <p className="text-sm italic text-neutral-500">Archived seasons show up here</p>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between text-sm text-neutral-500">
            {page > 1 ? pageLink(page - 1, "‹ Newer") : <span />}
            <span>
              Page {page} of {pages}
            </span>
            {page < pages ? pageLink(page + 1, "Older ›") : <span />}
          </div>
        )}
      </Card>
    </>
  );
}

const headerLink = "text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400";

interface SeasonItem {
  id: string;
  slug: string;
  name: string;
  is_private: boolean;
  starts_on: string | null;
  ends_on: string | null;
  archived_at: string | null;
}

export function Tile({
  href,
  title,
  icon,
  soon,
  children,
}: {
  href?: string;
  title: string;
  icon: string;
  soon?: boolean;
  children: ReactNode;
}) {
  const body = (
    <>
      <span className="flex items-center justify-between">
        <span className="text-lg font-semibold">
          <span aria-hidden className="mr-2">
            {icon}
          </span>
          {title}
        </span>
        {soon && <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500 dark:bg-neutral-800">Coming soon</span>}
      </span>
      <span className="mt-2 block text-sm text-neutral-500">{children}</span>
    </>
  );
  const base = "block rounded-xl border p-4 transition";
  return href && !soon ? (
    <Link href={href} className={`${base} border-neutral-200 hover:border-emerald-500 dark:border-neutral-800`}>
      {body}
    </Link>
  ) : (
    <div
      className={`${base} ${soon ? "border-dashed border-neutral-300 opacity-70 dark:border-neutral-700" : "border-neutral-200 dark:border-neutral-800"}`}
    >
      {body}
    </div>
  );
}
