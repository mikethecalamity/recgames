"use client";

import Link from "next/link";
import { usePathname, useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { ScrollRow } from "@/components/scroll-row";
import type { OrgPage } from "@/lib/types";

/**
 * Home, Standings and Schedule (while a season is active) and the organization's own pages. The pages under the open one
 * get a second row, and so do the seasons under Standings and Schedule when several are active. It stays on top while the page
 * scrolls (globals.css has its height, as --menu). The open page is underlined, the one it's under only bold. Not on
 * admin pages.
 */
export function OrgMenu({
  home,
  pages,
  seasons,
}: {
  home: string;
  pages: Omit<OrgPage, "body">[];
  seasons: { href: string; name: string }[];
}) {
  const segments = useSelectedLayoutSegments();
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  if (segments[0] === "admin") return null;
  const open = segments[0] === "pages" ? pages.find((p) => p.slug === segments[1]) : undefined;
  const top = open?.parent_id ?? open?.id;
  // The season page's tabs (season-tabs.tsx): the schedule is the one without a name in the address
  const parts = [
    { label: "Standings", tab: "standings", query: "?tab=standings" },
    { label: "Schedule", tab: null, query: "" },
  ];
  const part = seasons.some((s) => s.href === path) ? parts.find((p) => p.tab === tab) : undefined;
  const several = seasons.length > 1;
  const link = (href: string, label: string, here: boolean, above = false) => (
    <Link
      key={href}
      href={href}
      aria-current={here ? "page" : undefined}
      className={`flex shrink-0 items-center border-b-2 px-3 text-sm whitespace-nowrap transition-colors ${
        here ? "border-emerald-600 dark:border-emerald-500" : "border-transparent"
      } ${here || above ? "font-bold text-foreground" : "font-medium text-neutral-500 hover:text-foreground dark:text-neutral-400"}`}
    >
      {label}
    </Link>
  );
  const under = part
    ? several
      ? seasons.map((s) => link(s.href + part.query, s.name, s.href === path))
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
          {seasons.length > 0 && parts.map((p) => link(seasons[0].href + p.query, p.label, p === part && !several, p === part))}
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
