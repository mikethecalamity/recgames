import Link from "next/link";
import { Suspense } from "react";
import { UndoLaterProvider } from "@/components/undo-later";
import { requireLeagueAdmin, requireNamedUser } from "@/lib/auth";

/** League admin pages; site admins see a banner while they're in someone else's league. */
export default function LeagueAdminLayout({ children, params }: LayoutProps<"/[league]/admin">) {
  return (
    <>
      <Suspense fallback={null}>
        <NameGate />
      </Suspense>
      <Suspense fallback={null}>
        <SiteAdminBanner params={params} />
      </Suspense>
      <Suspense fallback={null}>
        <AdminNav params={params} />
      </Suspense>
      <UndoLaterProvider>{children}</UndoLaterProvider>
    </>
  );
}

/** No first and last name on their login yet: off to Account to add it. */
async function NameGate() {
  await requireNamedUser();
  return null;
}

async function SiteAdminBanner({ params }: { params: LayoutProps<"/[league]/admin">["params"] }) {
  const { league: slug } = await params;
  const { siteAdmin, league } = await requireLeagueAdmin(slug);
  if (!siteAdmin) return null;
  return (
    <div className="bg-violet-600 px-4 py-2 text-center text-sm text-white">
      Viewing <span className="font-semibold">{league.name}</span> as site admin. Changes you make here are logged.{" "}
      <Link href="/system" className="font-medium underline">
        Back to Site admin
      </Link>
    </div>
  );
}

async function AdminNav({ params }: { params: LayoutProps<"/[league]/admin">["params"] }) {
  const { league: slug } = await params;
  const { league } = await requireLeagueAdmin(slug);
  const link = "rounded-lg px-3 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800";
  return (
    <nav
      className="mx-auto flex w-full max-w-2xl items-center gap-1 px-4 pt-4 text-sm font-medium text-neutral-600 dark:text-neutral-300"
      aria-label="League admin"
    >
      <Link href={`/${league.slug}/admin`} className={link}>
        Home
      </Link>
      <Link href={`/${league.slug}/admin/seasons`} className={link}>
        Seasons
      </Link>
      <Link href={`/${league.slug}/admin/players`} className={link}>
        Players
      </Link>
      <Link href={`/${league.slug}/admin/settings`} className={link}>
        Settings
      </Link>
      <Link href={`/${league.slug}/admin/admins`} className={link}>
        Admins
      </Link>
    </nav>
  );
}
