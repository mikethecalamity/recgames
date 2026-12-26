import { everyRow } from "@/lib/paged";
import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { BulkPhotos } from "./bulk-photos";

export const metadata: Metadata = { title: "Import photos" };

export default function PhotosPage({ params }: PageProps<"/[org]/admin/players/photos">) {
  return (
    <Suspense fallback={<Page title="Import photos">Loading…</Page>}>
      <Photos params={params} />
    </Suspense>
  );
}

async function Photos({ params }: { params: PageProps<"/[org]/admin/players/photos">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgStaff(found.id);
  const players = await everyRow<{ id: string; slug: string; first_name: string; last_name: string; photo_path: string | null }>(
    (from, to) =>
      supabase
        .from("players")
        .select("id, slug, first_name, last_name, photo_path")
        .eq("org_id", org.id)
        .order("first_name")
        .order("last_name")
        .order("id")
        .range(from, to),
  );

  return (
    <Page title="Import photos" back={{ href: `/${org.slug}/admin/players`, label: "Players" }}>
      <p className="-mt-2 text-sm text-neutral-500">
        Choose several photos or a .zip of them. Named like &ldquo;Brianna Rivers.jpg&rdquo;, they&apos;re matched to players automatically;
        pick the rest from the list. Photos are cropped square and shrunk before uploading.
      </p>
      <BulkPhotos orgId={org.id} players={players ?? []} />
    </Page>
  );
}
