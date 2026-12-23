"use client";

import type { MouseEvent, ReactNode } from "react";
import { useStoredSwitch } from "./season-tabs";

/** The schedule's heading row: jump to this week, and hide past games (remembered on this device). */
export function ScheduleTools({ canHide, jumpTo, children }: { canHide: boolean; jumpTo: string | null; children: ReactNode }) {
  const [on, set] = useStoredSwitch("season-hide-done");

  const jump = (e: MouseEvent) => {
    let week = jumpTo ? document.getElementById(jumpTo) : null;
    // This week may be hidden as past: go on to the next one showing
    while (week && !week.getClientRects().length) week = week.nextElementSibling as HTMLElement | null;
    if (!week) return;
    e.preventDefault();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    week.scrollIntoView({ behavior: still ? "auto" : "smooth" });
    week.querySelector("h3")?.focus({ preventScroll: true });
  };

  return (
    <div className="group/sched @container space-y-6" data-hide-past={canHide && on ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold">Schedule</h2>
          {canHide && (
            <button
              type="button"
              onClick={() => set(!on)}
              className="py-1 text-sm italic text-neutral-500 hover:underline dark:text-neutral-400"
            >
              {on ? "Show past games" : "Hide past games"}
            </button>
          )}
        </div>
        {jumpTo && (
          // A plain link, so it works before the page's script does
          <a
            href={`#${jumpTo}`}
            onClick={jump}
            className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-700"
          >
            Jump to this week
          </a>
        )}
      </div>
      {children}
    </div>
  );
}
