"use client";

import { useState, type ReactNode } from "react";

/**
 * A choice as a segmented control (like the light/dark picker): the options side by side
 * in one pill, the picked one highlighted, and its explanation underneath. Real radio
 * inputs underneath, so it works in any form (and autosave forms save on change).
 */
export function Segmented({
  name,
  label,
  options,
  defaultValue,
}: {
  name: string;
  label: string;
  options: { value: string; label: string; hint?: ReactNode }[];
  defaultValue: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const picked = options.find((o) => o.value === value);
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="inline-flex flex-wrap rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700">
        {options.map((o) => (
          <label
            key={o.value}
            className={`cursor-pointer rounded-full px-4 py-1.5 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 has-[:disabled]:cursor-not-allowed ${
              value === o.value
                ? "bg-emerald-600 text-white"
                : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            }`}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => setValue(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
      {picked?.hint && <p className="text-xs text-neutral-500">{picked.hint}</p>}
    </fieldset>
  );
}
