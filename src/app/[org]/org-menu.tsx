"use client";

import Link from "next/link";
import { useSelectedLayoutSegments } from "next/navigation";
import { ScrollRow } from "@/components/scroll-row";
import type { OrgPage } from "@/lib/types";

/** Home and the organization's own pages; the pages under the open one get a second row. Not on admin pages. */
export function OrgMenu({ home, pages }: { home: string; pages: Omit<OrgPage, "body">[] }) {
  const segments = useSelectedLayoutSegments();
  if (segments[0] === "admin") return null;
  const open = segments[0] === "pages" ? pages.find((p) => p.slug === segments[1]) : undefined;
  const top = open?.parent_id ?? open?.id;
  const under = top ? pages.filter((p) => p.parent_id === top) : [];
  const link = (href: string, label: string, on: boolean, here: boolean) => (
    <Link
      key={href}
      href={href}
      aria-current={here ? "page" : undefined}
      className={`rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
        on ? "bg-emerald-600 text-white" : "text-neutral-600 hover:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-neutral-800"
      }`}
    >
      {label}
    </Link>
  );
  const row = "flex gap-1 overflow-x-auto p-1.5 [scrollbar-width:none]";
  return (
    <div className="border-b border-neutral-200 bg-neutral-100 px-2 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex justify-center">
        <ScrollRow className={row}>
          {link(home, "Home", !segments.length, !segments.length)}
          {pages.filter((p) => !p.parent_id).map((p) => link(`${home}/pages/${p.slug}`, p.title, p.id === top, p === open))}
        </ScrollRow>
      </div>
      {under.length > 0 && (
        <div className="flex justify-center">
          <ScrollRow className={row}>{under.map((p) => link(`${home}/pages/${p.slug}`, p.title, p === open, p === open))}</ScrollRow>
        </div>
      )}
    </div>
  );
}
