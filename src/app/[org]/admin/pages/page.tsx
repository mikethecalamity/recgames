import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import type { OrgPage } from "@/lib/types";
import { PagesEditor } from "./pages-editor";

export const metadata: Metadata = { title: "Pages" };

export default function PagesPage({ params }: PageProps<"/[org]/admin/pages">) {
  return (
    <Suspense fallback={<Page title="Pages">Loading…</Page>}>
      <Pages params={params} />
    </Suspense>
  );
}

async function Pages({ params }: { params: PageProps<"/[org]/admin/pages">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgAdmin(found.id);
  const { data, error } = await supabase
    .from("org_pages")
    .select("id, parent_id, slug, title, body")
    .eq("org_id", org.id)
    .order("sort_order")
    .order("created_at")
    .returns<OrgPage[]>();
  return (
    <Page title="Pages" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      {error ? (
        <p className="text-sm text-red-600">Couldn&apos;t load the pages. Reload to try again.</p>
      ) : (
        <PagesEditor orgId={org.id} orgSlug={org.slug} about={org.about ?? ""} pages={data} />
      )}
    </Page>
  );
}
