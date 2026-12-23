import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import type { OrgPage } from "@/lib/types";
import { googleSources } from "@/lib/google-content";
import { PagesEditor } from "./pages-editor";
import { RefreshButton } from "./refresh-button";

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
    <Page
      title="Pages"
      back={{ href: `/${org.slug}/admin`, label: org.name }}
      actions={
        <Suspense fallback={null}>
          <GoogleRefresh orgId={org.id} pages={[org.about ?? "", ...(data ?? []).map((p) => p.body)]} />
        </Suspense>
      }
    >
      {error ? (
        <p className="text-sm text-red-600">Couldn&apos;t load the pages. Reload to try again.</p>
      ) : (
        <PagesEditor orgId={org.id} orgSlug={org.slug} about={org.about ?? ""} pages={data} />
      )}
    </Page>
  );
}

/** Only when a page uses a Google Sheet or Doc */
async function GoogleRefresh({ orgId, pages }: { orgId: string; pages: string[] }) {
  const times = (await googleSources(pages)).map((s) => s.at);
  if (!times.length) return null;
  return <RefreshButton orgId={orgId} updatedAt={times.includes(null) ? null : Math.min(...(times as number[]))} />;
}
