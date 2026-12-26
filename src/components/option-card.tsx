import type { ChangeEvent, ReactNode } from "react";

/** One choice as a card: its name, a line under it, and a check when it's on. A real radio button or checkbox, so forms read it. */
export function OptionCard({
  type,
  name,
  value,
  label,
  hint,
  on,
  onChange,
}: {
  type: "radio" | "checkbox";
  name: string;
  value: string;
  label: string;
  hint: ReactNode;
  on: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label
      className={`cursor-pointer rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 has-[:disabled]:cursor-not-allowed ${
        on
          ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40"
          : "border-neutral-300 hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-neutral-700 dark:hover:bg-emerald-950/30"
      }`}
    >
      <input type={type} name={name} value={value} checked={on} onChange={onChange} className="sr-only" />
      <span className="flex items-center justify-between gap-2 font-semibold">
        {label}
        {on && (
          <svg
            viewBox="0 0 20 20"
            className="h-5 w-5 shrink-0 text-emerald-600"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.5}
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m4 10 4 4 8-8" />
          </svg>
        )}
      </span>
      <span className="mt-0.5 block text-sm text-neutral-500 dark:text-neutral-400">{hint}</span>
    </label>
  );
}
