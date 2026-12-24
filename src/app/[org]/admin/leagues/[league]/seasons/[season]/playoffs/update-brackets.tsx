"use client";

import { useState, useTransition } from "react";

/** Makes the brackets again for the teams the season has now. */
export function UpdateBrackets({ save, divisions }: { divisions: boolean; save: () => Promise<{ error?: string }> }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <p className="text-sm text-amber-700 dark:text-amber-400">
        The playoff games below were made for {divisions ? "other teams or divisions" : "a different number of teams"}. Updating makes them
        again: their dates and courts come from the brackets&apos; settings, and refs need assigning again.
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError("");
            try {
              const r = await save();
              if (r.error) setError(r.error);
            } catch {
              setError("Couldn't reach the server. Check your connection and try again.");
            }
          })
        }
        className="min-h-11 rounded-lg bg-emerald-600 px-5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
      >
        {pending ? "Updating…" : "Update the brackets"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
