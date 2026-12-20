"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

const WAIT = 6000;

type Pending = { id: string; message: string; commit: () => Promise<{ error?: string } | void>; timer: ReturnType<typeof setTimeout> };

const Ctx = createContext<{
  /** Hides it now, shows "Deleted … · Undo", and only really deletes it after a few seconds */
  later: (id: string, message: string, commit: () => Promise<{ error?: string } | void>) => void;
  pending: Set<string>;
} | null>(null);

/**
 * Deletes that can be undone, like Android's "Deleted · Undo" bar: the thing disappears right away,
 * and the real delete runs once the bar goes away (or the page is left). Undo just cancels it.
 */
export function UndoLaterProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const live = useRef<Pending[]>([]);
  useEffect(() => {
    live.current = items;
  }, [items]);

  const run = useCallback(async (p: Pending) => {
    clearTimeout(p.timer);
    setItems((xs) => xs.filter((x) => x.id !== p.id));
    const r = await p.commit();
    if (r && r.error) setError(r.error);
  }, []);

  const later = useCallback(
    (id: string, message: string, commit: Pending["commit"]) => {
      setError(null);
      // A newer one: finish the one before it now
      for (const p of live.current) void run(p);
      const p: Pending = { id, message, commit, timer: setTimeout(() => void run(p), WAIT) };
      live.current = [p];
      setItems([p]);
    },
    [run],
  );

  // Leaving the page (or closing the tab) finishes anything still waiting
  useEffect(() => {
    const flush = () => live.current.forEach((p) => void run(p));
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [run]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), WAIT);
    return () => clearTimeout(t);
  }, [error]);

  const shown = items[0];
  return (
    <Ctx.Provider value={{ later, pending: new Set(items.map((p) => p.id)) }}>
      {children}
      {(shown || error) && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4" role="status" aria-live="polite">
          <div className="pointer-events-auto flex max-w-md animate-[toast-in_200ms_ease-out] items-center gap-4 rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900">
            <span className="min-w-0 truncate">{shown ? shown.message : error}</span>
            {shown && (
              <button
                type="button"
                onClick={() => {
                  clearTimeout(shown.timer);
                  setItems((xs) => xs.filter((x) => x.id !== shown.id));
                }}
                className="shrink-0 font-bold text-emerald-400 hover:underline dark:text-emerald-700"
              >
                Undo
              </button>
            )}
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useUndoLater() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useUndoLater needs UndoLaterProvider");
  return ctx;
}

/** Hidden while its delete is waiting on the Undo bar */
export function HideWhilePending({ id, children }: { id: string; children: React.ReactNode }) {
  const ctx = useContext(Ctx);
  return ctx?.pending.has(id) ? null : <>{children}</>;
}
