"use client";

import { useState } from "react";
import { StatusText, type RowStatus } from "@/components/autosave";
import { clearPlayoffSeeds, fillPlayoffSeeds } from "./actions";

/** Fill and Clear for each bracket that has no scores yet, each with a confirm first; a failure shows the server's answer. */
export function FillSeeds({ seasonId, brackets }: { seasonId: string; brackets: { id: string; name: string; filled: boolean }[] }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-500">
        Once the regular season is finished, puts the teams from the final standings into a bracket&apos;s seeds. A bracket leaves this list
        when its first score is in.
      </p>
      <ul className="space-y-3">
        {brackets.map((b) => (
          <Bracket key={b.id} seasonId={seasonId} {...b} />
        ))}
      </ul>
    </div>
  );
}

function Bracket({ seasonId, id, name, filled }: { seasonId: string; id: string; name: string; filled: boolean }) {
  const [asking, setAsking] = useState<"fill" | "clear" | null>(null);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  const saving = status.state === "saving";
  async function run(what: "fill" | "clear") {
    setAsking(null);
    setStatus({ state: "saving" });
    try {
      const r = await (what === "fill" ? fillPlayoffSeeds : clearPlayoffSeeds)(seasonId, id);
      setStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
    } catch {
      setStatus({ state: "error", error: "Couldn't reach the server. Check your connection and try again." });
    }
  }
  const btn = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";
  return (
    <li className="flex flex-wrap items-center gap-3">
      {asking ? (
        <>
          <span className="text-sm">
            {asking === "fill" ? `Put the teams in ${name} now?` : `Clear the seeds in ${name}? They go back to Seed 1, Seed 2 and so on.`}
          </span>
          <button
            type="button"
            autoFocus
            onClick={() => run(asking)}
            className={`${btn} text-white ${asking === "fill" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"}`}
          >
            {asking === "fill" ? "Fill seeds" : "Clear seeds"}
          </button>
          <button
            type="button"
            onClick={() => setAsking(null)}
            className={`${btn} text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800`}
          >
            Cancel
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={saving}
            onClick={() => setAsking("fill")}
            className={`${btn} border border-neutral-300 hover:border-emerald-500 dark:border-neutral-700`}
          >
            Fill {name}
          </button>
          {filled && (
            <button
              type="button"
              disabled={saving}
              aria-label={`Clear ${name}`}
              onClick={() => setAsking("clear")}
              className="py-2 text-sm font-medium text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
            >
              Clear
            </button>
          )}
          <StatusText status={status} />
        </>
      )}
    </li>
  );
}
