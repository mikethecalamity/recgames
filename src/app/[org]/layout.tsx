import type { Metadata } from "next";
import { Suspense } from "react";
import { publicSeasonPath } from "@/app/paths";
import { activeSeasons, loadOrg } from "@/lib/org-load";
import { photoUrl } from "@/lib/photos";
import type { OrgPage } from "@/lib/types";
import { OrgMenu } from "./org-menu";
import { SocialLinks } from "./social-links";

/** A link sent in a message shows the organization's logo; each page adds its own title. */
export async function generateMetadata({ params }: LayoutProps<"/[org]">): Promise<Metadata> {
  const { org } = await loadOrg((await params).org);
  const description = `Schedules, standings and scores for ${org.name}.`;
  const logo = photoUrl(org.logo_path ?? null);
  return {
    description,
    openGraph: {
      siteName: "RecGames",
      type: "website",
      locale: "en_US",
      description,
      ...(logo && { images: [{ url: logo, alt: org.name }] }),
    },
    // A logo is square: the wide card would crop it
    twitter: { card: "summary" },
  };
}

/** Every page under an organization: its menu on top (public pages only, once it has an active season or pages of its own). */
export default function OrgLayout({ children, params }: LayoutProps<"/[org]">) {
  return (
    <>
      <Suspense fallback={null}>
        <Menu params={params} />
      </Suspense>
      {children}
      <Suspense fallback={null}>
        <Socials params={params} />
      </Suspense>
    </>
  );
}

async function Socials({ params }: { params: LayoutProps<"/[org]">["params"] }) {
  const { org } = await loadOrg((await params).org);
  return <SocialLinks name={org.name} handles={{ facebook: org.facebook, instagram: org.instagram, tiktok: org.tiktok }} />;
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
  return pages.length || seasons.length ? (
    <OrgMenu home={`/${org.slug}`} pages={pages} seasons={seasons} leagues={org.multiple_leagues} />
  ) : null;
}
