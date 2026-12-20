"use client";

import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";

const ODD = [1, 3, 5, 7, 9].map((n) => ({ value: String(n), label: String(n) }));

/** Regular-season match format for "sets" sports: every set counts (a number), or best of an odd number. */
export function MatchFormat({ set, kind, sets }: { set: string; kind: "fixed" | "best_of"; sets: number }) {
  const [k, setK] = useState(kind);
  const word = set.toLowerCase();
  const odd = Math.min(9, sets % 2 ? sets : sets + 1);
  return (
    <>
      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 text-sm font-medium">{set}s</legend>
        <div className="inline-flex flex-wrap rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700">
          {(
            [
              ["fixed", `Fixed ${word}s`],
              ["best_of", "Best of"],
            ] as const
          ).map(([v, label]) => (
            <label
              key={v}
              className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 ${
                k === v
                  ? "bg-emerald-600 text-white"
                  : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
              }`}
            >
              <input type="radio" name="set_format" value={v} checked={k === v} onChange={() => setK(v)} className="sr-only" />
              {label}
            </label>
          ))}
        </div>
        <p className="text-xs text-neutral-500">
          {k === "fixed" ? `Every ${word} is played and counts.` : `Play until one team has won a majority of the ${word}s.`}
        </p>
      </fieldset>
      {k === "fixed" ? (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{set}s per match</p>
          <Stepper key="fixed" name="sets_per_match" label={`${set}s per match`} min={1} max={9} defaultValue={sets} />
        </div>
      ) : (
        <Segmented key="best_of" name="sets_per_match" label={`Best of how many ${word}s`} options={ODD} defaultValue={String(odd)} />
      )}
    </>
  );
}
