"use client";

import Link from "next/link";
import { usePathname, useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { ScrollRow } from "@/components/scroll-row";
import type { OrgPage } from "@/lib/types";
import { SEASON_TABS } from "./season-tab-names";

/**
 * Home, the active season and the organization's own pages. The season is Standings and Schedule on a phone, where those
 * are tabs, and one Season from 1024px, where its page shows both side by side (season-tabs.tsx). The pages under the
 * open one get a second row, and so do the seasons when several are active. It stays on top while the page
 * scrolls (globals.css has its height, as --menu). The open page is underlined, the one it's under only bold. Not on
 * admin pages.
 */
export function OrgMenu({
  home,
  pages,
  seasons,
  leagues,
}: {
  home: string;
  pages: Omit<OrgPage, "body">[];
  seasons: { href: string; name: string }[];
  /** Several leagues: the button says so, and the seasons' row always shows, as "League · Season" */
  leagues: boolean;
}) {
  const segments = useSelectedLayoutSegments();
  // Addresses open in capitals too
  const path = usePathname().toLowerCase();
  const params = useSearchParams();
  const typed = params.get("tab");
  // As on the season page: the schedule is the tab without a name, and anything there's no tab for
  const tab = typed && typed !== "schedule" && Object.hasOwn(SEASON_TABS, typed) ? typed : null;
  if (segments[0] === "admin") return null;
  const open = segments[0] === "pages" ? pages.find((p) => p.slug === segments[1]) : undefined;
  const top = open?.parent_id ?? open?.id;
  const inSeason = seasons.some((s) => s.href.toLowerCase() === path);
  const several = seasons.length > 1 || leagues;
  // The division picked on the season page stays when the tab changes
  const division = inSeason && params.get("division");
  const query = (tab: string | null) => {
    const q = new URLSearchParams({ ...(tab && { tab }), ...(division && { division }) });
    return q.size ? `?${q}` : "";
  };
  // The open season, so its own Standings and Schedule are what those lead to
  const shown = seasons.find((s) => s.href.toLowerCase() === path) ?? seasons[0];
  const link = (href: string, label: string, here: boolean, above = false, className = "") => (
    <Link
      key={label + href}
      href={href}
      aria-current={here ? "page" : undefined}
      className={`flex shrink-0 items-center border-b-2 px-3 text-sm whitespace-nowrap transition-colors ${
        here ? "border-emerald-600 dark:border-emerald-500" : "border-transparent"
      } ${here || above ? "font-bold text-foreground" : "font-medium text-neutral-500 hover:text-foreground dark:text-neutral-400"} ${className}`}
    >
      {label}
    </Link>
  );
  const season = (label: string, search: string, current: boolean, className: string) =>
    link(shown.href + search, label, current && !several, current, className);
  const under = inSeason
    ? several
      ? seasons.map((s) => link(s.href + (tab === "standings" ? "?tab=standings" : ""), s.name, s.href.toLowerCase() === path))
      : []
    : pages.filter((p) => top && p.parent_id === top).map((p) => link(`${home}/pages/${p.slug}`, p.title, p === open));
  const row = "flex gap-1 overflow-x-auto [scrollbar-width:none]";
  return (
    <div
      data-org-menu={under.length ? 2 : 1}
      className="sticky top-0 z-30 border-b border-neutral-200 bg-neutral-100 px-2 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="flex justify-center">
        <ScrollRow className={`${row} h-12`}>
          {link(home, "Home", !segments.length)}
          {seasons.length > 0 && (
            <>
              {season("Standings", query("standings"), inSeason && tab === "standings", "lg:hidden")}
              {season("Schedule", query(null), inSeason && !tab, "lg:hidden")}
              {season(leagues ? "Leagues" : "Season", "", inSeason, "max-lg:hidden")}
            </>
          )}
          {pages.filter((p) => !p.parent_id).map((p) => link(`${home}/pages/${p.slug}`, p.title, p === open, p.id === top))}
        </ScrollRow>
      </div>
      {under.length > 0 && (
        <div className="flex justify-center">
          <ScrollRow className={`${row} h-10`}>{under}</ScrollRow>
        </div>
      )}
    </div>
  );
}
