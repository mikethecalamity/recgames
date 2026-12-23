"use client";

import { useState, useTransition } from "react";
import { SetBoxes } from "@/components/set-boxes";
import { MAX_PERIODS } from "@/lib/games/periods";
import type { SetScore } from "@/lib/games/sets";
import { saveMatchPeriods } from "./actions";

/** An admin's boxes for the score of each quarter, half, period or inning. They have to add up to the final score. */
export function PeriodEditor({
  leagueId,
  matchId,
  home,
  away,
  final,
  period,
  saved,
}: {
  leagueId: string;
  matchId: string;
  home: string;
  away: string;
  final: SetScore;
  period: { word: string; count: number };
  saved: SetScore[] | null;
}) {
  const word = period.word.toLowerCase();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<[string, string][]>(() =>
    saved ? saved.map((p) => [String(p.home), String(p.away)]) : Array.from({ length: period.count }, () => ["", ""]),
  );
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const total = (side: 0 | 1) => rows.reduce((n, r) => n + Number(r[side]), 0);
  const adds = total(0) === final.home && total(1) === final.away;

  function save(clear: boolean) {
    setError("");
    // Parts nobody filled in at the end weren't played; an empty box beside a filled one is 0
    const played = rows.slice(0, rows.findLastIndex((r) => r[0] || r[1]) + 1);
    start(async () => {
      try {
        const r = await saveMatchPeriods(leagueId, matchId, clear ? null : played.map((p) => [Number(p[0]), Number(p[1])]));
        if (r.error) setError(r.error);
        else setOpen(false);
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }

  const quiet =
    "min-h-11 rounded-lg border border-neutral-300 px-4 text-sm font-medium hover:border-emerald-500 disabled:opacity-50 dark:border-neutral-700";
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={quiet}>
        {saved ? "Edit" : "Add"} score by {word}
      </button>
    );
  return (
    <section className="space-y-4 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <h2 className="text-lg font-semibold">Score by {word}</h2>
      <SetBoxes home={home} away={away} rows={rows} setWord={word} disabled={pending} onChange={setRows} />
      {rows.length < MAX_PERIODS && (
        <button
          type="button"
          onClick={() => setRows([...rows, ["", ""]])}
          className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
        >
          + {period.word === "Inning" ? "Another inning" : "Overtime"}
        </button>
      )}
      <p className={`text-sm tabular-nums ${adds ? "text-neutral-500" : "text-amber-700 dark:text-amber-400"}`}>
        {adds ? "Adds up to the final score, " : `Adds up to ${total(0)}–${total(1)} so far. The final score is `}
        {final.home}–{final.away}.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || !adds || !rows.some((r) => r[0] || r[1])}
          onClick={() => save(false)}
          className="min-h-11 rounded-lg bg-emerald-600 px-5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={pending} onClick={() => setOpen(false)} className={quiet}>
          Cancel
        </button>
        {saved && (
          <button type="button" disabled={pending} onClick={() => save(true)} className={quiet}>
            Clear
          </button>
        )}
      </div>
    </section>
  );
}
