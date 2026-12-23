import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Watermark } from "@/components/logo";
import { RichText } from "@/components/rich-text";
import { loadOrg } from "@/lib/org-load";
import { GoogleRefresh } from "../../google-refresh";
import type { OrgPage } from "@/lib/types";

const loadPage = cache(async (orgSlug: string, slug: string) => {
  const { org, supabase } = await loadOrg(orgSlug);
  const { data } = await supabase.from("org_pages").select("*").eq("org_id", org.id).eq("slug", slug).maybeSingle<OrgPage>();
  return { org, page: data ?? notFound() };
});

export async function generateMetadata({ params }: PageProps<"/[org]/pages/[page]">): Promise<Metadata> {
  const { org: orgSlug, page: slug } = await params;
  const { org, page } = await loadPage(orgSlug, slug);
  return { title: `${page.title} · ${org.name}` };
}

export default function CustomPage({ params }: PageProps<"/[org]/pages/[page]">) {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-10">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

async function Content({ params }: { params: PageProps<"/[org]/pages/[page]">["params"] }) {
  const { org, page: slug } = await params;
  const { org: owner, page } = await loadPage(org, slug);
  return (
    <>
      <Watermark path={owner.logo_path ?? null} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="min-w-0 flex-1 text-3xl font-extrabold tracking-tight">{page.title}</h1>
        <Suspense fallback={null}>
          <GoogleRefresh orgId={owner.id} pageId={page.id} source={page.body} />
        </Suspense>
      </div>
      <RichText source={page.body} />
    </>
  );
}
