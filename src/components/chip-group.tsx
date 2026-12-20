"use client";

import { useEffect, useRef, useState } from "react";

// Chip size and gap in px (h-9 w-9, gap-1.5): used to work out how many fit on a line
const CHIP = 36;
const GAP = 6;

/**
 * How many chips go on each line for n chips in a box w px wide, keeping wrapped lines even:
 * 8 → [4, 4], 9 → [5, 4], 13 → [5, 4, 4] (rather than 7 + 1 or 5 + 5 + 3).
 */
export function balancedRows(n: number, w: number): number[] {
  const fit = Math.max(1, Math.floor((w + GAP) / (CHIP + GAP)));
  const lines = Math.max(1, Math.ceil(n / fit));
  const base = Math.floor(n / lines);
  const extra = n % lines;
  return Array.from({ length: lines }, (_, i) => base + (i < extra ? 1 : 0));
}

export type ChipOption = { value: number; label: string; disabled?: boolean; title?: string };

/**
 * Tappable chips for a short list of numbers (e.g. rounds). Tap the chosen chip again to clear it.
 * When they don't fit on one line, the lines are kept even.
 */
export function ChipGroup({
  label,
  options,
  value,
  onChange,
  disabled,
  className = "",
}: {
  label: string;
  options: ChipOption[];
  value: number | null;
  onChange: (value: number | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = width == null ? null : balancedRows(options.length, width);
  const starts = rows?.map((_, i) => rows.slice(0, i).reduce((a, b) => a + b, 0));
  const chip = (o: ChipOption) => {
    const on = o.value === value;
    return (
      <button
        key={o.value}
        type="button"
        role="radio"
        aria-checked={on}
        title={o.title}
        disabled={disabled || (o.disabled && !on)}
        onClick={() => onChange(on ? null : o.value)}
        className={`flex h-9 w-9 items-center justify-center rounded-full border text-sm font-medium transition-colors disabled:cursor-not-allowed ${
          on
            ? "border-emerald-600 bg-emerald-600 text-white disabled:opacity-70"
            : o.disabled
              ? "border-neutral-200 text-neutral-400 line-through dark:border-neutral-800 dark:text-neutral-600"
              : "border-neutral-300 text-neutral-700 hover:border-emerald-500 hover:bg-emerald-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-emerald-950/40"
        }`}
      >
        {o.label}
      </button>
    );
  };
  return (
    <div ref={box} role="radiogroup" aria-label={label} className={`flex gap-1.5 ${rows ? "flex-col" : "flex-wrap"} ${className}`}>
      {rows && starts
        ? rows.map((count, i) => (
            <div key={i} className="flex gap-1.5">
              {options.slice(starts[i], starts[i] + count).map(chip)}
            </div>
          ))
        : options.map(chip)}
    </div>
  );
}
