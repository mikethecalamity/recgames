"use client";

import { useState, useTransition } from "react";
import { decideScoreDispute } from "./actions";

export function DisputeButtons({ leagueId, disputeId }: { leagueId: string; disputeId: string }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const decide = (approve: boolean) => {
    setError("");
    start(async () => {
      try {
        setError((await decideScoreDispute(leagueId, disputeId, approve)).error ?? "");
      } catch {
        setError("Couldn't save. Check your connection, then try again.");
      }
    });
  };
  const button = "rounded-lg px-5 py-2.5 text-sm font-medium transition disabled:opacity-50";
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => decide(true)}
          className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`}
        >
          Approve
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => decide(false)}
          className={`${button} border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800`}
        >
          Deny
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
