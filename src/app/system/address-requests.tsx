"use client";

import { useState, useTransition } from "react";
import { decideOrgAddress } from "./actions";

export type AddressRequest = {
  orgId: string;
  name: string;
  from: string;
  to: string;
  by: string;
  reason: string | null;
  /** Why it can't be approved right now, if it can't */
  problem: string | null;
};

/** Organizations asking for a new web address. */
export function AddressRequests({ rows }: { rows: AddressRequest[] }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ error?: string; message?: string }>({});
  const decide = (r: AddressRequest, approve: boolean) => start(async () => setNote(await decideOrgAddress(r.orgId, r.to, approve)));
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {rows.map((r) => (
          <li key={r.orgId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold">{r.name}</p>
              <p className="break-all">
                /{r.from} → <span className="font-medium">/{r.to}</span>
              </p>
              <p className="break-words text-neutral-500">
                {r.by}
                {r.reason && `: “${r.reason}”`}
              </p>
              {r.problem && <p className="text-red-600 dark:text-red-400">{r.problem}</p>}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => decide(r, false)}
                className="rounded-lg border border-neutral-300 px-3 py-2 font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={pending || !!r.problem}
                onClick={() => decide(r, true)}
                className="rounded-lg bg-violet-600 px-3 py-2 font-medium text-white hover:bg-violet-700 disabled:opacity-50"
              >
                Approve
              </button>
            </div>
          </li>
        ))}
      </ul>
      {!rows.length && <p className="text-sm text-neutral-500">No requests.</p>}
      {note.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {note.error}
        </p>
      )}
      {note.message && <p className="text-sm text-emerald-700 dark:text-emerald-400">{note.message}</p>}
    </div>
  );
}
