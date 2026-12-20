"use client";

import { useEffect, useRef, useState } from "react";

/**
 * − [ 12 ] + : tap the buttons for small changes, or type the number straight into the box.
 * Works inside a plain form: the box posts its value under `name`. In an autosave form, typing saves when
 * you leave the box (like any field); button taps save once you stop tapping.
 */
export function Stepper({
  name,
  defaultValue,
  min,
  max,
  label,
}: {
  name: string;
  defaultValue: number;
  min: number;
  max: number;
  label: string;
}) {
  const [text, setText] = useState(String(defaultValue));
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const num = Number(text);
  const current = text.trim() === "" || !Number.isFinite(num) ? defaultValue : clamp(Math.round(num));
  const box = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const step = (d: number) => {
    setText(String(clamp(current + d)));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => box.current?.form?.requestSubmit(), 700);
  };
  const button =
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-neutral-300 text-xl leading-none text-neutral-700 hover:border-emerald-500 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-neutral-300 disabled:hover:bg-transparent dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-emerald-950/40";
  return (
    <div className="inline-flex items-center gap-2" data-save-on-leave>
      <button
        type="button"
        onClick={() => step(-1)}
        disabled={current <= min}
        aria-label={`Fewer ${label.toLowerCase()}`}
        className={button}
      >
        −
      </button>
      <input
        ref={box}
        name={name}
        value={text}
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label={label}
        onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ""))}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          // Tidy the box before the form reads it (e.g. 99 teams → 64)
          e.currentTarget.value = String(current);
          setText(String(current));
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            step(e.key === "ArrowUp" ? 1 : -1);
          }
        }}
        className="h-10 w-14 rounded-lg border border-neutral-300 bg-white text-center text-base font-semibold tabular-nums dark:border-neutral-700 dark:bg-neutral-900"
      />
      <button type="button" onClick={() => step(1)} disabled={current >= max} aria-label={`More ${label.toLowerCase()}`} className={button}>
        +
      </button>
    </div>
  );
}
