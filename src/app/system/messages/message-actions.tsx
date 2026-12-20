"use client";

import { useState, useTransition } from "react";
import { approveAccessRequest, setMessageStatus } from "../actions";

export function MessageActions({
  id,
  resolved,
  replyHref,
  access = false,
}: {
  id: string;
  resolved: boolean;
  replyHref: string;
  /** A Request access message: offer Approve */
  access?: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {error && <span className="text-xs text-red-600">{error}</span>}
      {note && <span className="text-xs text-emerald-700 dark:text-emerald-400">{note}</span>}
      {access && !resolved && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            confirm("Approve them to create leagues and email them a sign-up link?") &&
            start(async () => {
              setError(null);
              const r = await approveAccessRequest(id);
              setError(r.error ?? null);
              setNote(r.message ?? null);
            })
          }
          className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
        >
          Approve &amp; email invite
        </button>
      )}
      <a href={replyHref} className="rounded-lg px-3 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
        Reply by email
      </a>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await setMessageStatus(id, !resolved);
            setError(r.error ?? null);
          })
        }
        className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-50 ${
          resolved
            ? "border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            : "bg-emerald-600 text-white hover:bg-emerald-700"
        }`}
      >
        {pending ? "Saving…" : resolved ? "Reopen" : "Mark resolved"}
      </button>
    </span>
  );
}
