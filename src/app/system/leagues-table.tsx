"use client";

import { useState, useTransition } from "react";
import { usePager } from "@/components/pager";
import { addLeagueOwner, cancelOwnerInvite, removeLeagueOwner } from "./actions";

export type LeagueRow = {
  id: string;
  name: string;
  slug: string;
  orgSlug: string;
  isMain: boolean;
  created: string;
  owners: { userId: string; email: string }[];
  /** Emails invited as owners who haven't signed in yet */
  ownerInvites: string[];
  admins: number;
  isPrivate: boolean;
};

/** Every league on the site, searchable by name, address or owner email. */
export function LeaguesTable({ rows, accounts }: { rows: LeagueRow[]; accounts: { id: string; email: string }[] }) {
  const [managing, setManaging] = useState<string | null>(null);
  const [showing, setShowing] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const matches = term
    ? rows.filter((r) => [r.name, r.slug, r.orgSlug, ...r.owners.map((o) => o.email)].some((v) => v.toLowerCase().includes(term)))
    : rows;
  const { shown, controls, resetPage } = usePager(matches, rows.length);
  return (
    <div className="space-y-3">
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          resetPage();
        }}
        placeholder="Search by league, address or owner email"
        aria-label="Search leagues"
        className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
      />
      {matches.length ? (
        <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
              <div className="min-w-0">
                <p className="font-semibold">
                  {r.name} <span className="font-normal text-neutral-500">/{r.isMain ? r.orgSlug : `${r.orgSlug}/${r.slug}`}</span>
                  {r.isPrivate && (
                    <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                      Private
                    </span>
                  )}
                </p>
                <p className="text-sm text-neutral-500">
                  {r.owners.length ? (
                    <button
                      type="button"
                      onClick={() => setShowing(showing === r.id ? null : r.id)}
                      aria-expanded={showing === r.id}
                      className="hover:text-neutral-800 dark:hover:text-neutral-200"
                    >
                      {r.owners.length === 1 ? "Owner" : "Owners"} {showing === r.id ? "▲" : "▼"}
                    </button>
                  ) : (
                    "No owner"
                  )}{" "}
                  · {r.admins} admin
                  {r.admins === 1 ? "" : "s"} · since {new Date(r.created).toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                </p>
                {showing === r.id && (
                  <ul className="mt-1 space-y-0.5 text-sm text-neutral-600 dark:text-neutral-300">
                    {r.owners.map((o) => (
                      <li key={o.userId}>{o.email}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex gap-3 text-sm">
                <a href={r.isMain ? `/${r.orgSlug}` : `/${r.orgSlug}/${r.slug}`} className="text-neutral-500 hover:underline">
                  Public page
                </a>
                <button
                  type="button"
                  onClick={() => setManaging(managing === r.id ? null : r.id)}
                  aria-expanded={managing === r.id}
                  className="font-medium text-violet-700 hover:underline dark:text-violet-400"
                >
                  Owners
                </button>
                <a
                  href={`/${r.orgSlug}/admin/leagues/${r.slug}`}
                  className="font-medium text-violet-700 hover:underline dark:text-violet-400"
                >
                  Open as admin
                </a>
              </div>
              {managing === r.id && <OwnersPanel league={r} accounts={accounts} />}
            </li>
          ))}
        </ul>
      ) : null}
      {matches.length ? controls : <p className="text-sm text-neutral-500">{rows.length ? "No leagues match." : "No leagues yet."}</p>}
    </div>
  );
}

const box = "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm dark:border-neutral-700 dark:bg-neutral-900";

/** A league's owners: remove them, or add one from the accounts or by emailing a new address a login link. */
function OwnersPanel({ league, accounts }: { league: LeagueRow; accounts: { id: string; email: string }[] }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [accountId, setAccountId] = useState("");
  const [email, setEmail] = useState("");
  const ownerIds = new Set(league.owners.map((o) => o.userId));
  const run = (fn: () => Promise<{ error?: string; message?: string }>) =>
    start(async () => {
      setError(null);
      setMessage(null);
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        setMessage(r.message ?? null);
        setAccountId("");
        setEmail("");
      }
    });

  return (
    <div className="mt-2 w-full space-y-3 rounded-xl border border-violet-200 bg-violet-50/50 p-3 dark:border-violet-900 dark:bg-violet-950/30">
      <ul className="space-y-1 text-sm">
        {league.owners.map((o) => (
          <li key={o.userId} className="flex items-center justify-between gap-2">
            <span>{o.email}</span>
            <button
              type="button"
              disabled={pending || league.owners.length <= 1}
              title={league.owners.length <= 1 ? "A league needs at least one owner" : undefined}
              onClick={() =>
                confirm(`Remove ${o.email} as an owner of ${league.name}?`) && run(() => removeLeagueOwner(league.id, o.userId))
              }
              className="rounded-md px-2 py-0.5 text-red-600 hover:bg-red-50 disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-950"
            >
              Remove
            </button>
          </li>
        ))}
        {league.ownerInvites.map((e) => (
          <li key={e} className="flex items-center justify-between gap-2 text-neutral-500">
            <span>{e} (invited, hasn&apos;t signed in yet)</span>
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => cancelOwnerInvite(league.id, e))}
              className="rounded-md px-2 py-0.5 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
          </li>
        ))}
        {!league.owners.length && !league.ownerInvites.length && <li className="text-neutral-500">No owners yet.</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={accountId}
          onChange={(e) => (setAccountId(e.target.value), e.target.value && setEmail(""))}
          aria-label="Account"
          className={`${box} min-w-0 flex-1`}
        >
          <option value="">Pick an account…</option>
          {accounts
            .filter((a) => !ownerIds.has(a.id))
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.email}
              </option>
            ))}
        </select>
        <span className="text-sm text-neutral-500">or</span>
        <input
          type="email"
          value={email}
          onChange={(e) => (setEmail(e.target.value), e.target.value && setAccountId(""))}
          placeholder="new@email.com"
          aria-label="New owner's email"
          autoCapitalize="none"
          className={`${box} min-w-0 flex-1`}
        />
        <button
          type="button"
          disabled={pending || (!accountId && !email.trim())}
          onClick={() => run(() => addLeagueOwner(league.id, accountId ? { userId: accountId } : { email }))}
          className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
        >
          {pending ? "Saving…" : accountId ? "Make owner" : "Send link"}
        </button>
      </div>
      <p className="text-xs text-neutral-500">
        Picking an account makes them an owner right away. A new email gets a login link and becomes an owner when they sign in.
      </p>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {message && <p className="text-sm text-emerald-700 dark:text-emerald-400">{message}</p>}
    </div>
  );
}
