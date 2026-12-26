"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { DeleteBlocker } from "@/lib/accounts";
import { usePager } from "@/components/pager";
import { deleteAccount, sendAccountPasswordReset } from "./actions";

export interface AccountRow {
  id: string;
  email: string;
  created: string;
  lastSignIn: string | null;
  /** "BVLA (owner)", "Test (league admin)" */
  runs: string[];
  /** Why it can't be deleted, if it can't */
  blocker: DeleteBlocker | null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Every account, with Delete (blocked for yourself, site admins, and the only owner of an organization or league). */
export function Accounts({ rows }: { rows: AccountRow[] }) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const [pending, start] = useTransition();
  const q = query.trim().toLowerCase();
  const matches = rows.filter((r) => !q || r.email.toLowerCase().includes(q) || r.runs.some((o) => o.toLowerCase().includes(q)));
  const { shown, controls, resetPage } = usePager(matches, rows.length);

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          resetPage();
        }}
        placeholder="Search by email or organization"
        className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
      />
      <ul className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
            <span className="min-w-0">
              <span className="block truncate font-medium">{r.email || "(no email)"}</span>
              <span className="block text-xs text-neutral-500">
                Joined {day(r.created)} · {r.lastSignIn ? `last login ${day(r.lastSignIn)}` : "never logged in"}
                {r.runs.length > 0 && ` · ${r.runs.join(", ")}`}
              </span>
              {error?.id === r.id && <span className="block text-xs text-red-600 dark:text-red-400">{error.text}</span>}
              {note?.id === r.id && <span className="block text-xs text-emerald-700 dark:text-emerald-400">{note.text}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={pending || !r.email}
                onClick={() =>
                  confirm(`Email ${r.email} a link to reset their password?`) &&
                  start(async () => {
                    setError(null);
                    setNote(null);
                    const res = await sendAccountPasswordReset(r.id);
                    if (res.error) setError({ id: r.id, text: res.error });
                    else if (res.message) setNote({ id: r.id, text: res.message });
                  })
                }
                className="rounded-lg px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800"
              >
                Reset password
              </button>
              <button
                type="button"
                disabled={pending || !!r.blocker}
                title={r.blocker?.text}
                onClick={() =>
                  confirm(`Delete the account ${r.email}? They lose access to everything they run, and this can't be undone.`) &&
                  start(async () => {
                    setError(null);
                    setNote(null);
                    const res = await deleteAccount(r.id);
                    if (res.error) setError({ id: r.id, text: res.error });
                  })
                }
                className="shrink-0 rounded-lg px-3 py-1.5 text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:text-neutral-400 disabled:hover:bg-transparent dark:text-red-400 dark:hover:bg-red-950 dark:disabled:text-neutral-600"
              >
                Delete
              </button>
            </span>
            {r.blocker && (
              <span className="basis-full text-xs text-neutral-500">
                Can&apos;t delete: {r.blocker.text}
                {r.blocker.fix.map((f) => (
                  <Link key={f.href} prefetch={false} href={f.href} className="ml-2 text-violet-700 hover:underline dark:text-violet-400">
                    {f.name} admins
                  </Link>
                ))}
              </span>
            )}
          </li>
        ))}
        {shown.length === 0 && <li className="py-2 text-neutral-500">No accounts match.</li>}
      </ul>
      {matches.length > 0 && controls}
    </div>
  );
}
