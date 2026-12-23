"use client";

import { useState } from "react";
import { CopyIcon } from "@/components/copy-icon";

const primary = "rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700";
const secondary =
  "rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800";

/** Asks before adding a team's games to a calendar; picking the calendar is the yes. */
export function AddToCalendar({ team, feed }: { team: string; feed: string }) {
  const [open, setOpen] = useState<boolean | null>(null);
  // null until it has been opened, so Cancel puts the focus back on the button
  const webcal = feed.replace(/^https?:/, "webcal:");
  if (!open)
    return (
      <button type="button" className={primary} autoFocus={open === false} onClick={() => setOpen(true)}>
        Add to calendar
      </button>
    );
  return (
    <section className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="font-semibold">Add all {team} games to your calendar?</h2>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <a href={webcal} className={primary} autoFocus>
          Apple or Outlook
        </a>
        <a
          href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`}
          target="_blank"
          rel="noreferrer"
          className={primary}
        >
          Google
        </a>
        <button type="button" className={secondary} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      <p className="text-xs text-neutral-500">
        They stay up to date if the schedule changes. If Google doesn&apos;t ask to add them, open Google Calendar on a computer: Other
        calendars, From URL, and paste this link.
      </p>
      <p className="flex items-center gap-1 text-sm">
        Copy link <CopyIcon text={feed} label="Copy calendar link" />
      </p>
    </section>
  );
}
