"use client";

import { useState } from "react";
import { OptionCard } from "@/components/option-card";
import { SCORE_ENTRY_CHOICES, type ScoreRole } from "@/lib/games/scorecard";

/** "Who gets a scorecard" (whoever enters scores): a card each, any number of them (at least one). Real checkboxes, so the autosave form saves on change. */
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
      <div className="grid gap-2 sm:grid-cols-3">
        {choices.map((c) => {
          const on = picked.includes(c.value);
          return (
            <OptionCard
              key={c.value}
              type="checkbox"
              name="score_entry"
              value={c.value}
              label={c.label}
              hint={c.hint}
              on={on}
              onChange={(e) => {
                // The last one stays on, and nothing is saved
                if (on && picked.length === 1) return e.stopPropagation();
                setPicked(on ? picked.filter((v) => v !== c.value) : [...picked, c.value]);
              }}
            />
          );
        })}
      </div>
      {/* A saved role the cards don't offer yet (coaches) isn't dropped by saving */}
      {picked
        .filter((v) => !offered.includes(v))
        .map((v) => (
          <input key={v} type="hidden" name="score_entry" value={v} />
        ))}
      <p className="text-xs text-neutral-500">Pick one or more. Admins can always enter and change scores.</p>
    </fieldset>
  );
}
