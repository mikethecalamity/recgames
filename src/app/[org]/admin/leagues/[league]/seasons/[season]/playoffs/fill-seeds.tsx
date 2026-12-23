"use client";

import { useState } from "react";
import { StatusText, type RowStatus } from "@/components/autosave";
import { fillPlayoffSeeds } from "./actions";

/** "Fill playoff seeds" with a confirm first; shows the server's answer. */
export function FillSeeds({ seasonId }: { seasonId: string }) {
  const [confirm, setConfirm] = useState(false);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  async function run() {
    setConfirm(false);
    setStatus({ state: "saving" });
    try {
      const r = await fillPlayoffSeeds(seasonId);
      setStatus(r.error ? { state: "error", error: r.error } : { state: "saved", error: undefined });
    } catch {
      setStatus({ state: "error", error: "Couldn't reach the server. Check your connection and try again." });
    }
  }
  const btn = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";
  return (
    <div className="space-y-2">
      <p className="text-sm text-neutral-500">
        Once the regular season is finished, puts the teams from the final standings into every seed slot. A bracket that already has scores
        stays as it is.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {confirm ? (
          <>
            <span className="text-sm">Put the teams in the playoff games now?</span>
            <button type="button" onClick={run} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>
              Fill seeds
            </button>
            <button
              type="button"
              onClick={() => setConfirm(false)}
              className={`${btn} text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800`}
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={status.state === "saving"}
            onClick={() => setConfirm(true)}
            className={`${btn} border border-neutral-300 hover:border-emerald-500 dark:border-neutral-700`}
          >
            {status.state === "saving" ? "Filling…" : "Fill playoff seeds"}
          </button>
        )}
        {status.state === "saved" ? (
          <span className="text-sm text-emerald-600 dark:text-emerald-400">Playoff seeds filled.</span>
        ) : (
          <StatusText status={status.state === "saving" ? { state: "idle" } : status} />
        )}
      </div>
    </div>
  );
}
