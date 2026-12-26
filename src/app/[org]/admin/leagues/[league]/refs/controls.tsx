"use client";

import { useState, useTransition } from "react";
import { CHOSE } from "./chose";

type Run = () => Promise<{ error?: string; message?: string }>;

function useRun() {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ error?: string; message?: string }>({});
  const run = (work: Run) => {
    setNote({});
    start(async () => {
      try {
        setNote(await work());
      } catch {
        setNote({ error: "Couldn't save. Check your connection, then try again." });
      }
    });
  };
  const status = (note.error || note.message) && (
    <p role="status" className={`w-full text-sm ${note.error ? "text-red-600 dark:text-red-400" : "text-neutral-500"}`}>
      {note.error ?? note.message}
    </p>
  );
  return { pending, run, status };
}

/** A button that calls a server action and shows what came back. `ask` confirms first. */
export function ActionButton({ action, ask, className, children }: { action: Run; ask?: string; className?: string; children: string }) {
  const { pending, run, status } = useRun();
  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => (!ask || confirm(ask)) && run(action)}
        className={`rounded-lg px-2 py-2 text-sm font-medium hover:underline disabled:opacity-50 ${
          className ?? "text-emerald-700 dark:text-emerald-400"
        }`}
      >
        {children}
      </button>
      {status}
    </>
  );
}

/** One choice as chips; tapping one saves it. */
export function Chips({
  label,
  options,
  value,
  save,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  save: (value: string) => Promise<{ error?: string }>;
}) {
  const { pending, run, status } = useRun();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={pending}
          onClick={() => {
            if (o.value === value) return;
            window.dispatchEvent(new CustomEvent(CHOSE, { detail: o.value }));
            run(() => save(o.value));
          }}
          className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
            o.value === value
              ? "border-emerald-600 bg-emerald-600 text-white"
              : "border-neutral-300 text-neutral-700 hover:border-emerald-500 dark:border-neutral-700 dark:text-neutral-300"
          }`}
        >
          {o.label}
        </button>
      ))}
      {status}
    </div>
  );
}
