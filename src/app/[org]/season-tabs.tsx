"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { ScrollRow } from "@/components/scroll-row";
import { Switch } from "@/components/ui";

const LABELS = { standings: "Standings", schedule: "Schedule", playoffs: "Playoffs", teams: "Teams", checker: "Schedule checker" };
type Tab = keyof typeof LABELS;
const noChanges = () => () => {};

/** A switch remembered on this device. */
export function useStoredSwitch(key: string): [boolean, (on: boolean) => void] {
  const [picked, setPicked] = useState<boolean | null>(null);
  const saved = useSyncExternalStore(
    noChanges,
    () => {
      try {
        return localStorage.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    () => false,
  );
  const set = (on: boolean) => {
    setPicked(on);
    try {
      localStorage.setItem(key, on ? "1" : "0");
    } catch {
      // Storage blocked: the switch still works for this visit
    }
  };
  return [picked ?? saved, set];
}

/**
 * The season page's parts, all rendered by the server. Phones show the tab picked in the address (?tab=, the schedule
 * without one); desktops show them all, standings left of the schedule and the checker right of it, with the checker behind a switch.
 */
export function SeasonTabs(panels: Partial<Record<Tab, ReactNode>>) {
  const params = useSearchParams();
  const tabs = (Object.keys(LABELS) as Tab[]).filter((t) => panels[t]);
  const tab = tabs.find((t) => t === params.get("tab")) ?? "schedule";
  const [switchedOn, toggle] = useStoredSwitch("season-checker");
  const checker = !!panels.checker && switchedOn;

  // A tab picked by a link or Back may be off the edge of the strip: scroll the strip only, never the page
  useEffect(() => {
    const el = document.getElementById(`tab-${tab}`);
    const row = el?.parentElement;
    if (!el || !row) return;
    const [a, b] = [el.getBoundingClientRect(), row.getBoundingClientRect()];
    if (a.left < b.left || a.right > b.right) row.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }, [tab]);

  const open = (t: Tab) => {
    if (t === tab) return;
    const next = new URLSearchParams(params);
    if (t === "schedule") next.delete("tab");
    else next.set("tab", t);
    // No server round trip: Next keeps useSearchParams in step with the address, Back included
    window.history.pushState(null, "", next.size ? `?${next}` : window.location.pathname);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = tabs.indexOf(tab);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    open(next);
    document.getElementById(`tab-${next}`)?.focus();
  };
  const panel = (t: Tab, className = "") =>
    panels[t] && (
      <div
        id={`panel-${t}`}
        data-panel
        role="tabpanel"
        aria-labelledby={`tab-${t}`}
        className={`min-w-0 space-y-6 ${tab === t ? "" : "max-lg:hidden"} ${className}`}
      >
        {panels[t]}
      </div>
    );
  // Smaller desktops have no room for three: the checker goes above the schedule, still on the right (Tab still reaches it after)
  const columns = !checker
    ? panels.standings
      ? "lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]"
      : ""
    : panels.standings
      ? "lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)_minmax(0,22rem)] 2xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)_minmax(0,28rem)]"
      : "xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]";

  return (
    // data-wide: the page widens on desktop
    <div data-wide className="flex flex-col gap-6">
      {/* Without JavaScript nothing can be switched, so everything shows */}
      <noscript>
        <style>{"[data-panel]{display:block!important}[data-tabs]{display:none}"}</style>
      </noscript>
      <div data-tabs className="lg:hidden">
        <ScrollRow
          role="tablist"
          className="flex gap-1 overflow-x-auto rounded-lg bg-neutral-100 p-1 text-sm font-medium dark:bg-neutral-900"
        >
          {tabs.map((t) => (
            <button
              key={t}
              id={`tab-${t}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => open(t)}
              onKeyDown={onKeyDown}
              className={`flex-1 whitespace-nowrap rounded-md px-3 py-1.5 transition sm:flex-none sm:px-4 ${
                tab === t ? "bg-white shadow-sm dark:bg-neutral-800" : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
              }`}
            >
              {LABELS[t]}
            </button>
          ))}
        </ScrollRow>
      </div>
      {panels.checker && (
        <div className="hidden w-48 self-end lg:block">
          <Switch label="Schedule checker" checked={checker} onChange={(e) => toggle(e.target.checked)} />
        </div>
      )}
      <div className={`flex flex-col gap-6 lg:grid lg:items-start ${columns}`}>
        {panel(
          "standings",
          `lg:sticky lg:top-[calc(var(--menu,0px)+1rem)] lg:max-h-[calc(100dvh-var(--menu,0px)-2rem)] lg:overflow-y-auto ${checker ? "lg:max-xl:row-span-2" : ""}`,
        )}
        {panel("schedule", checker ? "lg:max-xl:row-start-2 lg:max-xl:-col-end-1" : "")}
        {panel(
          "checker",
          checker
            ? `lg:max-xl:row-start-1 lg:max-xl:-col-end-1 xl:sticky xl:top-[calc(var(--menu,0px)+1rem)] xl:max-h-[calc(100dvh-var(--menu,0px)-2rem)] xl:overflow-y-auto`
            : "lg:hidden",
        )}
      </div>
      {panel("teams")}
      {panel("playoffs")}
    </div>
  );
}
