"use client";

import { useState, useTransition } from "react";
import type { Sponsor, SponsorsMode } from "@/lib/sponsors";
import { setSponsorsMode } from "./actions";
import { SponsorsEditor } from "./sponsors-editor";

const options = (level: "league" | "season"): { value: SponsorsMode; label: string; hint: string }[] => {
  const above = level === "season" ? "league" : "organization";
  return [
    { value: "none", label: "No sponsors", hint: `No sponsors shown on ${level} pages` },
    { value: level === "season" ? "league" : "org", label: `Use ${above} sponsors`, hint: `Uses the ${above}'s sponsors` },
    { value: "add", label: `Add to ${above} sponsors`, hint: `Sponsors set here are shown after the ${above} sponsors` },
    { value: "own", label: `Replace ${above} sponsors`, hint: `Only sponsors set here are shown on ${level} pages` },
  ];
};

/** A league or season shows no sponsors, the level above's, those plus its own, or only its own. */
export function SponsorModes({
  level,
  id,
  mode: saved,
  initial,
  readOnly = false,
}: {
  level: "league" | "season";
  id: string;
  mode: SponsorsMode;
  initial: Sponsor[];
  readOnly?: boolean;
}) {
  const [mode, setMode] = useState(saved);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const choose = (next: SponsorsMode) => {
    setMode(next);
    start(async () => {
      setError(null);
      const result = await setSponsorsMode(level, id, next);
      if (result.error) {
        setError(result.error);
        setMode(saved);
      }
    });
  };

  return (
    <div className="space-y-3">
      <fieldset disabled={readOnly || pending}>
        <legend className="sr-only">Sponsors</legend>
        <SponsorModeCards level={level} value={mode} onChange={choose} />
      </fieldset>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {(mode === "add" || mode === "own") && !readOnly && (
        <SponsorsEditor key={initial.map((s) => s.id).join()} level={level} id={id} initial={initial} />
      )}
    </div>
  );
}

/** The sponsor choices as option cards (a radio group named sponsors_mode, so forms can read it) */
function SponsorModeCards({
  level,
  value,
  onChange,
}: {
  level: "league" | "season";
  value: SponsorsMode;
  onChange: (mode: SponsorsMode) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {options(level).map((o) => {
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
