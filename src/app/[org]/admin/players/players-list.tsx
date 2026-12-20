"use client";

import Link from "next/link";
import { useState } from "react";
import { Input } from "@/components/ui";

type Filter = "active" | "inactive" | "all";

export function PlayersList({ base, players }: { base: string; players: { id: string; name: string; active: boolean }[] }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("active");
  const term = q.trim().toLowerCase();
  const shown = players.filter(
    (p) => (filter === "all" || p.active === (filter === "active")) && (!term || p.name.toLowerCase().includes(term)),
  );
  return (
    <div className="space-y-3">
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search by name"
        aria-label="Search players"
        autoComplete="off"
      />
      <div className="flex gap-2" role="group" aria-label="Show">
        {(["active", "inactive", "all"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`rounded-full border px-3 py-1 text-sm capitalize ${
              filter === f
                ? "border-emerald-600 bg-emerald-50 font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                : "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            }`}
          >
            {f}
          </button>
        ))}
      </div>
      <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {shown.map((p) => (
          <li key={p.id}>
            <Link href={`${base}/${p.id}`} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0 truncate font-medium">{p.name}</span>
              {!p.active && <span className="shrink-0 text-xs text-neutral-500">Inactive</span>}
            </Link>
          </li>
        ))}
        {shown.length === 0 && <li className="py-3 text-sm text-neutral-500">No players match.</li>}
      </ul>
    </div>
  );
}
