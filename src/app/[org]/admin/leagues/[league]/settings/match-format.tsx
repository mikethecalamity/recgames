"use client";

import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";

const ODD = [1, 3, 5, 7, 9].map((n) => ({ value: String(n), label: String(n) }));

/** "Sets | Best of" pill. Posts its value under `name` when given (for forms). */
export function KindPill({
  set,
  value,
  onChange,
  name,
}: {
  set: string;
  value: "fixed" | "best_of";
  onChange: (k: "fixed" | "best_of") => void;
  name?: string;
}) {
  return (
    <div className="inline-flex flex-wrap rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700">
      {(
        [
          ["fixed", `${set}s`],
          ["best_of", "Best of"],
        ] as const
      ).map(([v, label]) => (
        <label
          key={v}
          className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 ${
            value === v
              ? "bg-emerald-600 text-white"
              : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          }`}
        >
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  );
}

const oddNear = (n: number) => Math.min(9, n % 2 ? n : n + 1);

/**
 * Controlled match format for the playoff editor: the pill plus the number (all sets count = N sets, best of = odd N).
 * Changes call `onChange` at once (the stepper once you stop tapping or leave it).
 */
export function FormatPicker({
  id,
  set,
  value,
  onChange,
}: {
  id: string;
  set: string;
  value: { kind: "fixed" | "best_of"; sets: number };
  onChange: (f: { kind: "fixed" | "best_of"; sets: number }) => void;
}) {
  const word = set.toLowerCase();
  return (
    <div className="space-y-2">
      <KindPill
        set={set}
        value={value.kind}
        name={`kind-${id}`}
        onChange={(kind) => onChange({ kind, sets: kind === "best_of" ? oddNear(value.sets) : value.sets })}
      />
      {value.kind === "fixed" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const sets = Number(new FormData(e.currentTarget).get("sets"));
            if (sets >= 1 && sets <= 9 && sets !== value.sets) onChange({ kind: "fixed", sets });
          }}
          onBlur={(e) => e.currentTarget.requestSubmit()}
        >
          <Stepper key={`f${id}`} name="sets" label={`${word}s, all count`} min={1} max={9} defaultValue={value.sets} />
        </form>
      ) : (
        <div onChange={(e) => onChange({ kind: "best_of", sets: Number((e.target as HTMLInputElement).value) })}>
          <Segmented
            key={`b${id}`}
            name={`odd-${id}`}
            label={`Best of how many ${word}s`}
            options={ODD}
            defaultValue={String(oddNear(value.sets))}
          />
        </div>
      )}
    </div>
  );
}

/** Regular-season match format for "sets" sports: every set counts (a number), or best of an odd number. */
export function MatchFormat({ set, kind, sets }: { set: string; kind: "fixed" | "best_of"; sets: number }) {
  const [k, setK] = useState(kind);
  const word = set.toLowerCase();
  const odd = oddNear(sets);
  return (
    <>
      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 text-sm font-medium">{set}s</legend>
        <KindPill set={set} value={k} onChange={setK} name="set_format" />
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
