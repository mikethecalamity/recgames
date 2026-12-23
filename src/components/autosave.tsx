"use client";

import { useState, type FocusEvent, type ReactNode } from "react";

export type RowStatus = { state: "idle" | "saving" | "saved" | "error"; error?: string };

/** In an onBlur handler: did focus leave the element (not just move between its own inputs)? */
export function focusLeft(e: FocusEvent<HTMLElement>): boolean {
  return !e.currentTarget.contains(e.relatedTarget as Node | null);
}

/**
 * In an onBlur handler that folds something away: waits until the tap or click that moved the focus is over. Folding it
 * sooner moves what's below out from under the pointer, and the click misses.
 */
export function afterPress(fn: () => void) {
  if (document.querySelector(":active")) window.addEventListener("mouseup", () => setTimeout(fn), { once: true });
  else fn();
}

export function StatusText({ status }: { status: RowStatus }) {
  if (status.state === "saving") return <span className="text-xs text-neutral-500">Saving…</span>;
  if (status.state === "saved") return <span className="text-xs text-emerald-600 dark:text-emerald-400">Saved</span>;
  if (status.state === "error") return <span className="text-xs text-red-600 dark:text-red-400">{status.error}</span>;
  return null;
}

export function TrashButton({ onClick, label, disabled }: { onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="rounded-lg p-2 text-neutral-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950 dark:hover:text-red-400"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"
        />
      </svg>
    </button>
  );
}

export function AddButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
    >
      <span aria-hidden className="text-lg leading-none">
        +
      </span>{" "}
      {children}
    </button>
  );
}

export const inputClass = "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900";

/** Bottom row of an editor box: its add button on the left, Save on the right. */
export function SaveBar({ onSave, children }: { onSave: () => Promise<boolean>; children?: ReactNode }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  async function save() {
    setState("saving");
    const ok = await onSave();
    setState(ok ? "saved" : "error");
    if (ok) setTimeout(() => setState((s) => (s === "saved" ? "idle" : s)), 1500);
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
      <div>{children}</div>
      <div className="flex items-center gap-3">
        {state === "saved" && <span className="text-sm text-emerald-600 dark:text-emerald-400">All changes saved</span>}
        {state === "error" && <span className="text-sm text-red-600 dark:text-red-400">Fix the rows marked above</span>}
        <button
          type="button"
          onClick={save}
          disabled={state === "saving"}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
        >
          {state === "saving" ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
