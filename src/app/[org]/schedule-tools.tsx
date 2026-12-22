"use client";

import type { MouseEvent, ReactNode } from "react";
import { Switch } from "@/components/ui";
import { useStoredSwitch } from "./season-tabs";

/** The schedule's heading row: jump to this week, and hide what's done (remembered on this device). */
export function ScheduleTools({ canHide, jumpTo, children }: { canHide: boolean; jumpTo: string | null; children: ReactNode }) {
  const [on, set] = useStoredSwitch("season-hide-done");

  const jump = (e: MouseEvent) => {
    let week = jumpTo ? document.getElementById(jumpTo) : null;
    // This week may be hidden as completed: go on to the next one showing
    while (week && !week.getClientRects().length) week = week.nextElementSibling as HTMLElement | null;
    if (!week) return;
    e.preventDefault();
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    week.scrollIntoView({ behavior: still ? "auto" : "smooth" });
    week.querySelector("h3")?.focus({ preventScroll: true });
  };

  return (
    <div className="group/sched @container space-y-6" data-hide-done={canHide && on ? "" : undefined}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="mr-auto text-lg font-semibold">Schedule</h2>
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
        {canHide && (
          <div className="w-full sm:w-60">
            <Switch label="Hide completed games" checked={on} onChange={(e) => set(e.target.checked)} />
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
