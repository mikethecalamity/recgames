"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { refreshPages } from "./google-actions";

const never = () => () => {};

/** `updatedAt`: when the oldest copy of a Google Sheet or Doc was made, or null when one couldn't be loaded. */
export function RefreshButton({ orgId, updatedAt }: { orgId: string; updatedAt: number | null }) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  // In the admin's own time zone, which the server doesn't know
  const time = useSyncExternalStore(
    never,
    () => (updatedAt ? new Date(updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""),
    () => "",
  );
  return (
    // Beside the title; the note goes on its own line under both
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          start(async () => {
            try {
              setError((await refreshPages(orgId)).error ?? "");
            } catch {
              setError("Couldn't reach the server. Check your connection and try again.");
            }
          })
        }
        className="ml-auto min-h-11 shrink-0 rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:border-emerald-500 disabled:opacity-50 dark:border-neutral-700"
      >
        {busy ? "Refreshing…" : "Refresh now"}
      </button>
      {error && (
        <p role="alert" className="basis-full text-right text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <p className="basis-full text-right text-xs text-neutral-500">
        {time && `Last updated ${time}. `}Google can take about 5 minutes to publish an edit.
      </p>
    </>
  );
}
