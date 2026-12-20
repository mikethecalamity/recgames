"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const SHOW_FOR = 5000;

/**
 * "Moved Ann Lee · Undo" bar that pops up from the bottom for a few seconds
 * after a change, like archiving in Google Messages.
 */
export function useUndoToast() {
  const [toast, setToast] = useState<{ message: string; undo: () => void; key: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((message: string, undo: () => void) => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, undo, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), SHOW_FOR);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const element = toast ? (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4" role="status" aria-live="polite">
      <div
        key={toast.key}
        className="pointer-events-auto flex max-w-md animate-[toast-in_200ms_ease-out] items-center gap-4 rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
      >
        <span className="min-w-0 truncate">{toast.message}</span>
        <button
          type="button"
          onClick={() => {
            toast.undo();
            setToast(null);
          }}
          className="shrink-0 font-bold text-emerald-400 hover:underline dark:text-emerald-700"
        >
          Undo
        </button>
      </div>
    </div>
  ) : null;

  return { show, element };
}

/** A tiny buzz when something is picked up (Android; iPhones don't allow it on websites). */
export function buzz() {
  try {
    navigator.vibrate?.(15);
  } catch {
    // not supported
  }
}
