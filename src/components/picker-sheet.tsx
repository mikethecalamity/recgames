"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { inputClass } from "@/components/autosave";
import { WithIcons } from "./trophy";

export type SheetOption = { id: string; name: string; hint?: string; disabled?: boolean };

/**
 * A field that opens a searchable list: a bottom sheet on phones, a centered panel on wider screens.
 * For long lists (players) where a native dropdown means a lot of scrolling.
 */
export function PickerSheet({
  value,
  options,
  onChange,
  placeholder,
  title,
  disabled,
  defaultOpen,
  onClose,
  className = "",
  ariaLabel,
}: {
  value: string;
  options: SheetOption[];
  onChange: (id: string) => void;
  placeholder: string;
  title: string;
  disabled?: boolean;
  /** Open as soon as it appears (for "pick a partner" style flows) */
  defaultOpen?: boolean;
  /** Called when the sheet closes without a choice */
  onClose?: () => void;
  className?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(!!defaultOpen && !disabled);
  const picked = options.find((o) => o.id === value);

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`${inputClass} flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
      >
        <span className={`truncate ${picked ? "" : "text-neutral-500"}`}>
          {picked ? picked.name : placeholder}
          {picked?.hint && (
            <span className="ml-1.5 text-sm text-neutral-500">
              <WithIcons text={picked.hint} />
            </span>
          )}
        </span>
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4 shrink-0 text-neutral-500"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m5 8 5 5 5-5" />
        </svg>
      </button>
      {open && (
        <Sheet
          title={title}
          options={options}
          value={value}
          onPick={(id) => {
            setOpen(false);
            if (id !== value) onChange(id);
          }}
          onDismiss={() => {
            setOpen(false);
            onClose?.();
          }}
        />
      )}
    </>
  );
}

function Sheet({
  title,
  options,
  value,
  onPick,
  onDismiss,
}: {
  title: string;
  options: SheetOption[];
  value: string;
  onPick: (id: string) => void;
  onDismiss: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Jump straight to typing with a mouse; on phones the keyboard would cover the list
    if (window.matchMedia("(pointer: fine)").matches) search.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onDismiss();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [onDismiss]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;
  }, [options, query]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onDismiss}
        className="absolute inset-0 bg-black/40 motion-safe:animate-[fade-in_150ms]"
      />
      <div className="relative flex max-h-[80dvh] w-full flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] shadow-xl motion-safe:animate-[sheet-up_200ms_ease-out] sm:max-w-md sm:rounded-2xl dark:bg-neutral-900">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-neutral-300 sm:hidden dark:bg-neutral-700" aria-hidden />
        <div className="flex items-center justify-between px-4 pt-3">
          <h2 className="font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
        </div>
        <div className="px-4 py-3">
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const only = shown.filter((o) => !o.disabled);
                if (only.length === 1) onPick(only[0].id);
              }
            }}
            placeholder="Search players"
            aria-label="Search"
            className={`${inputClass} w-full`}
          />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
          {shown.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                disabled={o.disabled}
                onClick={() => onPick(o.id)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-3 text-left disabled:cursor-not-allowed disabled:opacity-40 ${
                  o.id === value ? "bg-emerald-50 dark:bg-emerald-950/40" : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                }`}
              >
                <span className="truncate">{o.name}</span>
                <span className="flex shrink-0 items-center gap-2 text-sm text-neutral-500">
                  {o.hint && <WithIcons text={o.hint} />}
                  {o.id === value && (
                    <svg
                      viewBox="0 0 20 20"
                      className="h-5 w-5 text-emerald-600"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      aria-label="Selected"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="m4 10 4 4 8-8" />
                    </svg>
                  )}
                </span>
              </button>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-neutral-500">
              {query.trim() ? `No one matches “${query.trim()}”.` : "No players to pick from."}
            </li>
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
