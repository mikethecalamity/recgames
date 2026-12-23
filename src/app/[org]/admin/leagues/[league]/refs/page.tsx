import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { HideWhilePending } from "@/components/undo-later";
import { leagueHome } from "@/lib/organizations";
import { allPlayers } from "@/lib/roster";
import { adminLeague } from "../../../admin-league";
import { setRefActive } from "./actions";
import { AddRef } from "./add-ref";
import { DeleteRefButton } from "./delete-ref";
import { ActionButton } from "./controls";
import { leagueRefs } from "./load";

export const metadata: Metadata = { title: "Referees" };

type Params = PageProps<"/[org]/admin/leagues/[league]/refs">["params"];

export default function RefsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Referees">Loading…</Page>}>
      <Refs params={params} />
    </Suspense>
  );
}

async function Refs({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug } = await params;
  const { league, org, supabase } = await adminLeague(orgSlug, leagueSlug);
  if (league.has_refs === false) notFound();
  const [refs, players] = await Promise.all([leagueRefs(supabase, league.id, org.contact_rule), allPlayers(supabase, org.id)]);
  if (!players) throw new Error("Couldn't load your players");
  const taken = new Set(refs.map((r) => r.playerId));

  return (
    <Page title="Referees" back={leagueHome(org, league)}>
      <Card title={`Refs (${refs.length})`}>
        {refs.length === 0 && <p className="text-sm text-neutral-500">No refs yet. They don&apos;t have to be on a team.</p>}
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {refs.map((r) => (
            <HideWhilePending key={r.id} id={r.id}>
              <li className="flex flex-wrap items-center gap-x-2 py-1">
                <div className="min-w-0 flex-1">
                  <p className={`truncate ${r.active ? "" : "text-neutral-400"}`}>
                    {r.name}
                    {!r.active && " · Inactive"}
                  </p>
                  <p className="text-xs break-words text-neutral-500">
                    {[r.phone, r.email].filter(Boolean).join(" · ") || "No contact info"}
                  </p>
                  {r.active && r.needs && <p className="text-xs text-amber-700 dark:text-amber-400">{r.needs}</p>}
                </div>
                <Link
                  href={`/${org.slug}/admin/players/${r.playerId}`}
                  aria-label={`Edit ${r.name}`}
                  className="rounded-lg px-2 py-2 text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  Edit
                </Link>
                <ActionButton action={setRefActive.bind(null, league.id, r.id, !r.active)}>
                  {r.active ? "Mark inactive" : "Mark active"}
                </ActionButton>
                <DeleteRefButton leagueId={league.id} officialId={r.id} name={r.name} />
              </li>
            </HideWhilePending>
          ))}
        </ul>
        <div className="border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <AddRef
            leagueId={league.id}
            eventId={null}
            players={players
              .filter((p) => p.active && !taken.has(p.id))
              .map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() }))
              .sort((a, b) => a.name.localeCompare(b.name))}
          />
        </div>
      </Card>
    </Page>
  );
}
