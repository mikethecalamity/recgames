import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { loadVenues } from "./load";
import { VenuesEditor } from "./venues-editor";

export const metadata: Metadata = { title: "Venues" };

export default function VenuesPage({ params }: PageProps<"/[org]/admin/venues">) {
  return (
    <Suspense fallback={<Page title="Venues">Loading…</Page>}>
      <Venues params={params} />
    </Suspense>
  );
}

async function Venues({ params }: { params: PageProps<"/[org]/admin/venues">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgAdmin(found.id);
  const venues = await loadVenues(supabase, org.id);
  return (
    <Page title="Venues" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <p className="text-sm text-neutral-500">
        Parks and gyms you play at. Leagues pick the ones they use, and each season picks its courts and times. A park can have no courts.
      </p>
      <VenuesEditor orgId={org.id} initial={venues} />
    </Page>
  );
}
