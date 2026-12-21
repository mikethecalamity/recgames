"use client";

import { useState, useTransition } from "react";
import type { Sponsor } from "@/lib/sponsors";
import type { SponsorsMode } from "@/lib/sponsors";
import { setSeasonSponsorsMode } from "./actions";
import { SponsorsEditor } from "./sponsors-editor";

export const SPONSOR_OPTIONS: { value: SponsorsMode; label: string; hint: string }[] = [
  { value: "none", label: "No sponsors", hint: "No sponsors shown on season pages" },
  { value: "league", label: "Use league sponsors", hint: "Uses the league's sponsors" },
  { value: "add", label: "Add to league sponsors", hint: "Sponsors set here are shown after the league sponsors" },
  { value: "own", label: "Replace league sponsors", hint: "Only sponsors set here are shown on season pages" },
];

/** A season shows no sponsors, the league's, the league's plus its own, or only its own. */
export function SeasonSponsors({
  seasonId,
  mode: saved,
  initial,
  readOnly,
}: {
  seasonId: string;
  mode: SponsorsMode;
  initial: Sponsor[];
  readOnly: boolean;
}) {
  const [mode, setMode] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const choose = (next: SponsorsMode) => {
    setMode(next);
    start(async () => {
      setError(null);
      const result = await setSeasonSponsorsMode(seasonId, next);
      if (result.error) {
        setError(result.error);
        setMode(saved);
      }
    });
  };

  return (
    <div className="space-y-3">
      <fieldset disabled={readOnly || pending}>
        <legend className="sr-only">Season sponsors</legend>
        <SponsorModeCards value={mode} onChange={choose} />
      </fieldset>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {(mode === "add" || mode === "own") && !readOnly && (
        <SponsorsEditor key={initial.map((s) => s.id).join()} level="season" id={seasonId} initial={initial} />
      )}
    </div>
  );
}

/** The sponsor choices as option cards (a radio group named sponsors_mode, so forms can read it) */
export function SponsorModeCards({ value, onChange }: { value: SponsorsMode; onChange: (mode: SponsorsMode) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {SPONSOR_OPTIONS.map((o) => {
        const on = value === o.value;
        return (
          <label
            key={o.value}
            className={`cursor-pointer rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-500 has-[:disabled]:cursor-not-allowed ${
              on
                ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40"
                : "border-neutral-300 hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-neutral-700 dark:hover:bg-emerald-950/30"
            }`}
          >
            <input type="radio" name="sponsors_mode" value={o.value} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
            <span className="flex items-center justify-between gap-2 font-semibold">
              {o.label}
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
            <span className="mt-0.5 block text-sm text-neutral-500">{o.hint}</span>
          </label>
        );
      })}
    </div>
  );
}
