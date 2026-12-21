"use client";

import { RELOAD_MESSAGE } from "@/lib/saved-draft";
import { RELOADING } from "./update-watcher";

/** Shown when a server call failed; the import is saved in this tab and comes back after the reload. */
export function ReloadNotice({ message = RELOAD_MESSAGE }: { message?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
      <span>{message}</span>
      <button
        type="button"
        onClick={() => {
          window.dispatchEvent(new Event(RELOADING));
          // Give photo saving (IndexedDB) a moment to finish
          setTimeout(() => window.location.reload(), 400);
        }}
        className="rounded-lg bg-amber-600 px-4 py-2 font-medium text-white hover:bg-amber-700"
      >
        Reload
      </button>
    </div>
  );
}
