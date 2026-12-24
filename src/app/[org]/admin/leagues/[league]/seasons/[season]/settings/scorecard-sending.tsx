"use client";

import { useState, useTransition } from "react";
import { sendTestScorecard } from "./actions";

/** The season's own part of the Scorecards card: what's next, and a test. */
export function ScorecardSending({ seasonId, next, now }: { seasonId: string; next: string; now: string | null }) {
  const [note, setNote] = useState<{ error?: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      {now && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Going out now, {now}</p>}
      <p className="text-sm text-neutral-500">Next: {next}</p>
      <button
        type="button"
        disabled={pending}
        className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400"
        onClick={() => {
          setNote(null);
          start(async () => {
            try {
              const r = await sendTestScorecard(seasonId);
              setNote(
                "error" in r
                  ? { error: true, text: r.error }
                  : { text: r.sent === "both" ? "Emailed and texted to you." : r.sent === "text" ? "Texted to you." : "Emailed to you." },
              );
            } catch {
              setNote({ error: true, text: "Couldn't send it. Check your connection, then try again." });
            }
          });
        }}
      >
        {pending ? "Sending…" : "Send me a test"}
      </button>
      {note && (
        <p role="status" className={`text-sm ${note.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
