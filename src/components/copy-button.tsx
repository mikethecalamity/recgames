"use client";

import { useState } from "react";

/** A button that copies a longer text, like a prompt for an AI. */
export function CopyButton({ text, children }: { text: string; children: string }) {
  const [state, setState] = useState<"" | "Copied" | "Couldn't copy">("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("Copied");
    } catch {
      setState("Couldn't copy");
    }
    setTimeout(() => setState(""), 2000);
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="min-h-11 rounded-lg border border-neutral-300 px-2.5 text-sm sm:px-4 font-medium hover:border-emerald-500 dark:border-neutral-700"
    >
      <span aria-live="polite">{state || children}</span>
    </button>
  );
}
