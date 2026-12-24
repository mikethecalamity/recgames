"use client";

import {
  Fragment,
  createContext,
  useActionState,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/types";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/** Lets SubmitButton show "Saving…" for ActionForm (which submits without a native form action). */
const Pending = createContext<boolean | null>(null);

/**
 * A form wired to a server action, showing its error or success message.
 * Fields keep what was typed after saving (React would otherwise reset them to
 * the values the page loaded with, which looks like the save didn't stick).
 * `resetOnSuccess` clears them after a successful save instead (e.g. invites, passwords).
 */
export function ActionForm({
  action,
  children,
  className = "space-y-4",
  resetOnSuccess = false,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [pending, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    start(() => formAction(data));
  }

  useEffect(() => {
    if (resetOnSuccess && state?.message && !state.error) form.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <Pending.Provider value={pending}>
      <form ref={form} onSubmit={onSubmit} className={className}>
        {children}
        {state?.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {state.error}
          </p>
        )}
        {state?.message && <p className="text-sm text-emerald-700 dark:text-emerald-400">{state.message}</p>}
        {state?.confirm && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
            <p>{state.confirm.text}</p>
            <SubmitButton variant="secondary" name="confirmed" value={state.confirm.value}>
              Use it anyway
            </SubmitButton>
          </div>
        )}
      </form>
    </Pending.Provider>
  );
}

export function SubmitButton({
  children,
  variant = "primary",
  name,
  value,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  name?: string;
  value?: string;
}) {
  const fromForm = useContext(Pending);
  const status = useFormStatus();
  const pending = fromForm ?? status.pending;
  const styles = {
    primary: "bg-emerald-600 text-white hover:bg-emerald-700",
    secondary: "border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800",
    danger: "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950",
  }[variant];
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${styles}`}
    >
      {pending ? "Saving…" : children}
    </button>
  );
}

/**
 * A settings form with no Save button: switches, choices and dropdowns save the moment
 * they change; typed boxes save when you leave them (click or tab away) or press Enter.
 * Dropdowns inside an element marked `data-save-on-leave` (e.g. month + year) wait until
 * you leave that group, so half-filled pairs aren't saved. A small pill at the bottom of
 * the screen shows Saving… / Saved / what went wrong.
 */
export function AutoSaveForm({
  action,
  children,
  className = "space-y-4",
  onUndo,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  /** The boxes went back to what's saved (a refused change, or a No): put back anything kept outside them */
  onUndo?: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const dirty = useRef(false);
  const busy = useRef(false);
  const again = useRef(false);
  const [status, setStatus] = useState<{ kind: "saving" | "saved" | "error"; text: string } | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [undone, setUndone] = useState(0);

  async function save() {
    if (!form.current) return;
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    dirty.current = false;
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setStatus({ kind: "saving", text: "Saving…" });
    let result: FormState;
    try {
      const data = new FormData(form.current);
      result = await action(undefined, data);
      // Asked again when things changed meanwhile
      while (result?.confirm) {
        if (confirm(result.confirm.text)) {
          data.set("confirmed", result.confirm.value);
          result = await action(undefined, data);
        } else result = { error: "Not changed.", undo: true };
      }
    } catch (e) {
      // redirect() after a save (e.g. a season's address changed) isn't a failure
      if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
      result = { error: "Couldn't save. Check your connection, then try again." };
    }
    busy.current = false;
    if (result?.undo) {
      again.current = false;
      setUndone((n) => n + 1);
      onUndo?.();
    }
    if (result?.error) {
      setStatus({ kind: "error", text: result.error });
    } else {
      setStatus({ kind: "saved", text: result?.message && result.message !== "Saved." ? `✓ ${result.message}` : "✓ Saved" });
      hideTimer.current = setTimeout(() => setStatus(null), 2500);
    }
    if (again.current) {
      again.current = false;
      void save();
    }
  }

  const savesNow = (el: EventTarget) =>
    el instanceof HTMLInputElement
      ? (el.type === "checkbox" || el.type === "radio") && !el.closest("[data-save-on-leave]")
      : el instanceof HTMLSelectElement && !el.closest("[data-save-on-leave]");

  return (
    <form
      ref={form}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        // Enter in a typed box saves it (there's no submit button for the browser to press)
        if (e.key === "Enter" && e.target instanceof HTMLInputElement && !savesNow(e.target)) {
          e.preventDefault();
          if (dirty.current) void save();
        }
      }}
      onChange={(e) => {
        if (savesNow(e.target)) void save();
        else dirty.current = true;
      }}
      onBlur={(e) => {
        if (!dirty.current) return;
        // Leaving a month + year pair (or any data-save-on-leave group) only counts once focus is outside it
        const group = (e.target as HTMLElement).closest("[data-save-on-leave]");
        if (group && e.relatedTarget instanceof Node && group.contains(e.relatedTarget)) return;
        void save();
      }}
    >
      <Fragment key={undone}>{children}</Fragment>
      {status && (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4" role="status" aria-live="polite">
          <span
            className={`max-w-md rounded-full px-4 py-2 text-sm font-medium shadow-lg ${
              status.kind === "error"
                ? "bg-red-600 text-white"
                : status.kind === "saved"
                  ? "bg-emerald-600 text-white"
                  : "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
            }`}
          >
            {status.text}
          </span>
        </div>
      )}
    </form>
  );
}
