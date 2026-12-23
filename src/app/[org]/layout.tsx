import { Suspense } from "react";
import { publicSeasonPath } from "@/app/paths";
import { activeSeasons, loadOrg } from "@/lib/org-load";
import type { OrgPage } from "@/lib/types";
import { OrgMenu } from "./org-menu";

/** Every page under an organization: its menu on top (public pages only, once it has an active season or pages of its own). */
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
  const [{ data }, active] = await Promise.all([
    supabase
      .from("org_pages")
      .select("id, parent_id, slug, title")
      .eq("org_id", org.id)
      .order("sort_order")
      .order("created_at")
      .returns<Omit<OrgPage, "body">[]>(),
    activeSeasons(org),
  ]);
  const pages = data ?? [];
  const seasons = active
    .filter((s) => org.multiple_leagues || s.leagues.is_main)
    .map((s) => ({
      href: publicSeasonPath(org.slug, s.leagues, s.slug),
      name: org.multiple_leagues ? `${s.leagues.name} · ${s.name}` : s.name,
    }));
  return pages.length || seasons.length ? <OrgMenu home={`/${org.slug}`} pages={pages} seasons={seasons} /> : null;
}
