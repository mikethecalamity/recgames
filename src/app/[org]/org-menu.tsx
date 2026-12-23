"use client";

import Link from "next/link";
import { useSelectedLayoutSegments } from "next/navigation";
import { ScrollRow } from "@/components/scroll-row";
import type { OrgPage } from "@/lib/types";

/**
 * Home and the organization's own pages; the pages under the open one get a second row. It stays on top while the page
 * scrolls (globals.css has its height, as --menu). The open page is underlined, the one it's under only bold. Not on
 * admin pages.
 */
export function OrgMenu({ home, pages }: { home: string; pages: Omit<OrgPage, "body">[] }) {
  const segments = useSelectedLayoutSegments();
  if (segments[0] === "admin") return null;
  const open = segments[0] === "pages" ? pages.find((p) => p.slug === segments[1]) : undefined;
  const top = open?.parent_id ?? open?.id;
  const under = top ? pages.filter((p) => p.parent_id === top) : [];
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
  const row = "flex gap-1 overflow-x-auto [scrollbar-width:none]";
  return (
    <div
      data-org-menu={under.length ? 2 : 1}
      className="sticky top-0 z-30 border-b border-neutral-200 bg-neutral-100 px-2 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="flex justify-center">
        <ScrollRow className={`${row} h-12`}>
          {link(home, "Home", !segments.length)}
          {pages.filter((p) => !p.parent_id).map((p) => link(`${home}/pages/${p.slug}`, p.title, p === open, p.id === top))}
        </ScrollRow>
      </div>
      {under.length > 0 && (
        <div className="flex justify-center">
          <ScrollRow className={`${row} h-10`}>{under.map((p) => link(`${home}/pages/${p.slug}`, p.title, p === open))}</ScrollRow>
        </div>
      )}
    </div>
  );
}
