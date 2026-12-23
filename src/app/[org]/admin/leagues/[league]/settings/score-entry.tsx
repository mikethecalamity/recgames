"use client";

import { useState } from "react";
import { SCORE_ENTRY_CHOICES, type ScoreRole } from "@/lib/games/scorecard";

/** "Who gets a scorecard" (whoever enters scores): chips, any number of them (at least one). Real checkboxes, so the autosave form saves on change. */
export function ScoreEntry({
  defaultValue,
  onPick,
  refs,
}: {
  defaultValue: ScoreRole[];
  onPick?: (v: ScoreRole[]) => void;
  /** The league has refs */
  refs: boolean;
}) {
  const [picked, setPickedOnly] = useState(defaultValue);
  const setPicked = (v: ScoreRole[]) => {
    setPickedOnly(v);
    onPick?.(v);
  };
  const choices = SCORE_ENTRY_CHOICES.filter((c) => refs || c.value !== "refs");
  const offered = choices.map((c) => c.value);
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-medium">Who gets a scorecard</legend>
      {choices.map((c) => {
        const on = picked.includes(c.value);
        return (
          <label key={c.value} className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
            <input
              type="checkbox"
              name="score_entry"
              value={c.value}
              checked={on}
              // The last one stays on
              onChange={() => setPicked(on ? (picked.length > 1 ? picked.filter((v) => v !== c.value) : picked) : [...picked, c.value])}
              className="peer sr-only"
            />
            <span
              className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 ${
                on
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-neutral-300 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
              }`}
            >
              {c.label}
            </span>
            <span className="text-xs text-neutral-500">{c.hint}</span>
          </label>
        );
      })}
      {/* A saved role the chips don't offer yet (coaches) isn't dropped by saving */}
      {picked
        .filter((v) => !offered.includes(v))
        .map((v) => (
          <input key={v} type="hidden" name="score_entry" value={v} />
        ))}
      <p className="text-xs text-neutral-500">They can enter scores from it. Admins can always enter and change scores.</p>
    </fieldset>
  );
}
