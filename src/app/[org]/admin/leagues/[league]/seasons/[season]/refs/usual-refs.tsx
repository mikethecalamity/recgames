"use client";

import { useState } from "react";
import { Chips } from "../../../refs/controls";

interface Choice {
  label: string;
  value: string;
  save: (value: string) => Promise<{ error?: string }>;
}

/** The usual ref: one for every game, or one per court. */
export function UsualRefs({
  options,
  every,
  courts,
}: {
  options: { value: string; label: string }[];
  every: Choice;
  courts: (Choice & { id: string })[];
}) {
  const [perCourt, setPerCourt] = useState(!every.value && courts.length > 1);
  return (
    <div className="space-y-4">
      {courts.length > 1 && (
        <div className="inline-flex rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              type="button"
              aria-pressed={perCourt === v}
              onClick={() => setPerCourt(v)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium ${
                perCourt === v ? "bg-emerald-600 text-white" : "text-neutral-600 dark:text-neutral-300"
              }`}
            >
              {v ? "One per court" : "One for every game"}
            </button>
          ))}
        </div>
      )}
      {(perCourt ? courts : [every]).map((c) => (
        <div key={c.label} className="space-y-1.5">
          <p className="text-sm font-medium">{c.label}</p>
          <Chips label={c.label} options={options} value={c.value} save={c.save} />
        </div>
      ))}
    </div>
  );
}
