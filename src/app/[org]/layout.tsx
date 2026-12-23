import { Suspense } from "react";
import { loadOrg } from "@/lib/org-load";
import type { OrgPage } from "@/lib/types";
import { OrgMenu } from "./org-menu";

/** Every page under an organization: its menu on top (public pages only, once it has pages of its own). */
export default function OrgLayout({ children, params }: LayoutProps<"/[org]">) {
  return (
    <>
      <Suspense fallback={null}>
        <Menu params={params} />
      </Suspense>
      {children}
    </>
  );
}

async function Menu({ params }: { params: LayoutProps<"/[org]">["params"] }) {
  const { org, supabase } = await loadOrg((await params).org);
  const { data } = await supabase
    .from("org_pages")
    .select("id, parent_id, slug, title")
    .eq("org_id", org.id)
    .order("sort_order")
    .order("created_at")
    .returns<Omit<OrgPage, "body">[]>();
  return data?.length ? <OrgMenu home={`/${org.slug}`} pages={data} /> : null;
}
