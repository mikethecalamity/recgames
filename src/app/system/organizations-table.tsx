"use client";

import Link from "next/link";
import { useState } from "react";
import { usePager } from "@/components/pager";

export type OrgRow = {
  id: string;
  name: string;
  slug: string;
  created: string;
  owners: string[];
  isPrivate: boolean;
};

/** Every organization on the site, searchable by name, address or owner email. Its leagues are on its own pages (Mike, Dec 26). */
export function OrganizationsTable({ rows }: { rows: OrgRow[] }) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const matches = term ? rows.filter((r) => [r.name, r.slug, ...r.owners].some((v) => v.toLowerCase().includes(term))) : rows;
  const { shown, controls, resetPage } = usePager(matches, rows.length);
  const link = "font-medium text-violet-700 hover:underline dark:text-violet-400";
  return (
    <div className="space-y-3">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          resetPage();
        }}
        placeholder="Search by organization, address or owner email"
        aria-label="Search organizations"
        className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
      />
      {matches.length > 0 && (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {r.name} <span className="font-normal text-neutral-500">/{r.slug}</span>
                  {r.isPrivate && (
                    <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      Private
                    </span>
                  )}
                </p>
                <p className="text-sm break-words text-neutral-500">
                  {r.owners.length ? `Owner${r.owners.length === 1 ? "" : "s"}: ${r.owners.join(", ")}` : "No owner"} · since{" "}
                  {new Date(r.created).toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                </p>
              </div>
              <div className="flex gap-3 text-sm">
                <Link prefetch={false} href={`/${r.slug}`} className="text-neutral-500 hover:underline">
                  Public page
                </Link>
                {/* Site admins count as owners there */}
                <Link prefetch={false} href={`/${r.slug}/admin/admins`} className={link}>
                  Owners
                </Link>
                <Link prefetch={false} href={`/${r.slug}/admin`} className={link}>
                  Open as admin
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {matches.length ? (
        controls
      ) : (
        <p className="text-sm text-neutral-500">{rows.length ? "No organizations match." : "No organizations yet."}</p>
      )}
    </div>
  );
}
