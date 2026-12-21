import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetOnLeave } from "@/components/reset-on-leave";
import { Page } from "@/components/ui";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { ImportPlayers } from "../import-players";

export const metadata: Metadata = { title: "Import players" };

export default function ImportPlayersPage({ params }: PageProps<"/[org]/admin/players/import">) {
  return (
    <Suspense fallback={<Page title="Import players">Loading…</Page>}>
      <Import params={params} />
    </Suspense>
  );
}

async function Import({ params }: { params: PageProps<"/[org]/admin/players/import">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org } = await requireOrgStaff(found.id);
  return (
    <Page title="Import players" back={{ href: `/${org.slug}/admin/players`, label: "Players" }}>
      <p className="-mt-2 text-sm text-neutral-500">Add new players or update existing ones from a spreadsheet.</p>
      <ResetOnLeave>
        <ImportPlayers slug={org.slug} orgId={org.id} />
      </ResetOnLeave>
    </Page>
  );
}
