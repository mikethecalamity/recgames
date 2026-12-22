"use client";

import { useState, useTransition } from "react";
import { Switch } from "@/components/ui";
import { sendTestScorecard } from "./actions";

/** The season's own part of the Scorecards card: the switch (part of the autosave form), a test, and what's next. */
export function ScorecardSending({ seasonId, on, archived, next }: { seasonId: string; on: boolean; archived: boolean; next: string }) {
  const [note, setNote] = useState<{ error?: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <Switch
        name="scorecards_auto"
        label="Send scorecards automatically"
        hint="Turns on automatic scorecards. Emails about a score someone entered go out either way."
        defaultChecked={on}
        disabled={archived}
      />
      {/* A disabled box isn't submitted: keep what's saved */}
      {archived && on && <input type="hidden" name="scorecards_auto" value="on" />}
      <p className="text-sm text-neutral-500">
        {on ? "Next" : "Next, once it's on"}: {next}
      </p>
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
