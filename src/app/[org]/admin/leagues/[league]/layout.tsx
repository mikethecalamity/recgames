import Link from "next/link";
import { Suspense } from "react";
import { leagueAdminPath } from "@/lib/organizations";

/** A league's pages: a small nav under the organization's. */
export default function LeagueAdminLayout({ children, params }: LayoutProps<"/[org]/admin/leagues/[league]">) {
  return (
    <>
      <Suspense fallback={null}>
        <LeagueNav params={params} />
      </Suspense>
      {children}
    </>
  );
}

async function LeagueNav({ params }: { params: LayoutProps<"/[org]/admin/leagues/[league]">["params"] }) {
  const { org, league } = await params;
  const base = leagueAdminPath(org, league);
  const link = "rounded-lg px-3 py-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800";
  return (
    <nav
      className="mx-auto flex w-full max-w-2xl items-center gap-1 px-4 pt-2 text-sm font-medium text-neutral-500 dark:text-neutral-400"
      aria-label="League"
    >
      <Link href={base} className={link}>
        League
      </Link>
      <Link href={`${base}/seasons`} className={link}>
        Seasons
      </Link>
      <Link href={`${base}/settings`} className={link}>
        Settings
      </Link>
      <Link href={`${base}/admins`} className={link}>
        Admins
      </Link>
    </nav>
  );
}
