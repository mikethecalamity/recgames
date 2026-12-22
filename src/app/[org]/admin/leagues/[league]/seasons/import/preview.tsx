"use client";

import { useState } from "react";
import { BracketDiagram } from "@/app/[org]/bracket-diagram";
import { ScrollRow } from "@/components/scroll-row";
import { Card } from "@/components/ui";
import type { ImportView } from "@/lib/season-import-preview";
import { ScheduleChecker } from "../[season]/schedule/schedule-checker";

const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

function Flags({ title, list, tone }: { title: string; list: ImportView["flags"]; tone: string }) {
  if (!list.length) return null;
  return (
    <div className="space-y-1">
      <h3 className={`text-sm font-semibold ${tone}`}>
        {title} ({list.length})
      </h3>
      <ul className={`max-h-60 space-y-1 overflow-y-auto text-sm ${tone}`}>
        {list.map((f, i) => (
          <li key={i}>{f.text}</li>
        ))}
      </ul>
    </div>
  );
}

/** What the import would make: flags first, then the schedule beside its checker, then the brackets. Tabs on a phone. */
export function ImportPreview({ view }: { view: ImportView }) {
  const { setup, games, results, brackets, flags } = view;
  const [tab, setTab] = useState("schedule");
  const tabs = [["schedule", "Schedule"], ["checker", "Checker"], ...(brackets.length ? [["playoffs", "Playoffs"]] : [])];
  const show = (name: string) => (tab === name ? "" : "hidden lg:block");
  const names = new Map(setup.teams.map((t) => [t.id, t.name]));

  return (
    <div className="space-y-4">
      <Card title="Check before importing">
        {!flags.length && <p className="text-sm text-neutral-500">Nothing looks wrong.</p>}
        <Flags title="Looks wrong" list={flags.filter((f) => f.level === "error")} tone="text-red-600 dark:text-red-400" />
        <Flags title="Worth a look" list={flags.filter((f) => f.level === "look")} tone="text-amber-700 dark:text-amber-400" />
        {flags.length > 0 && (
          <p className="text-xs text-neutral-500">You can still import. To change something, fix the file and read it again.</p>
        )}
      </Card>

      <div
        className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm font-medium lg:hidden dark:bg-neutral-900"
        role="tablist"
        aria-label="Preview"
      >
        {tabs.map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={`flex-1 rounded-md px-3 py-1 ${
              tab === value
                ? "bg-white shadow-sm dark:bg-neutral-800"
                : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className={`min-w-0 space-y-4 lg:max-h-[80vh] lg:overflow-y-auto ${show("schedule")}`}>
          {setup.nights.map((n) => (
            <Card key={n.dayId} title={day(n.date)}>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {games.map((g, i) =>
                  g.night !== n.dayId ? null : (
                    <li key={i} className="py-2">
                      <p className="text-xs text-neutral-500">
                        {clock(g.slot)} · {n.places.find((p) => p.key === g.place)?.label ?? "No court"}
                      </p>
                      <p className="text-sm">
                        {names.get(g.home)} <span className="text-neutral-500">vs</span> {names.get(g.away)}
                      </p>
                      {results[i] && <p className="text-xs text-neutral-500">{results[i]}</p>}
                    </li>
                  ),
                )}
              </ul>
            </Card>
          ))}
        </div>
        <div className={`min-w-0 lg:max-h-[80vh] lg:overflow-y-auto ${show("checker")}`}>
          <ScheduleChecker setup={setup} games={games} />
        </div>
      </div>

      {brackets.length > 0 && (
        <div className={show("playoffs")}>
          <Card title="Playoffs">
            {brackets.map((b) => (
              <div key={b.name} className="min-w-0 space-y-2">
                <h3 className="font-semibold">{b.name}</h3>
                {b.games.length ? (
                  <ScrollRow className="overflow-x-auto pb-2">
                    <BracketDiagram games={b.games} />
                  </ScrollRow>
                ) : (
                  <p className="text-sm text-neutral-500">Not set yet.</p>
                )}
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}
