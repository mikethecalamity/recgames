"use client";

import { useState, useTransition } from "react";
import { OptionCard } from "@/components/option-card";
import type { Sponsor, SponsorsMode } from "@/lib/sponsors";
import { setSponsorsMode } from "./actions";
import { SponsorsEditor } from "./sponsors-editor";

const options = (level: "league" | "season"): { value: SponsorsMode; label: string; hint: string }[] => {
  const above = level === "season" ? "league" : "organization";
  return [
    { value: "none", label: "No sponsors", hint: `Nothing at the bottom of ${level} pages` },
    { value: level === "season" ? "league" : "org", label: `Use ${above} sponsors`, hint: `The same list, and it stays up to date` },
    { value: "add", label: `Add to ${above} sponsors`, hint: `Yours below, after the ${above}'s` },
    { value: "own", label: `Replace ${above} sponsors`, hint: `Only the ones you add below` },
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
      {options(level).map((o) => (
        <OptionCard
          key={o.value}
          type="radio"
          name="sponsors_mode"
          value={o.value}
          label={o.label}
          hint={o.hint}
          on={value === o.value}
          onChange={() => onChange(o.value)}
        />
      ))}
    </div>
  );
}
