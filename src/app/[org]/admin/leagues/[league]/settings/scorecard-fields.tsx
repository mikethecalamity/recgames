"use client";

import { useState } from "react";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";
import type { ScorecardSettings } from "@/lib/games/scorecard-send";
import { ScoreEntry } from "./score-entry";

const WHEN = [
  { value: "0", label: "At the first game" },
  { value: "15", label: "15 min" },
  { value: "30", label: "30 min" },
  { value: "60", label: "1 hour" },
  { value: "120", label: "2 hours" },
].map((o) => (o.value === "0" ? o : { ...o, hint: "Before their first game." }));

const HOW = [
  { value: "text", label: "Text", hint: "A text. Anyone with no phone gets an email." },
  { value: "email", label: "Email", hint: "Email only, never a text." },
  { value: "both", label: "Both", hint: "A text and an email, each to whoever has that contact." },
];

/** The scorecard settings, the same on the league and on a season that changes them. `textsOff`: why nobody can be texted. */
export function ScorecardFields({ defaultValue, textsOff }: { defaultValue: ScorecardSettings; textsOff: string | null }) {
  const [entry, setEntry] = useState(defaultValue.entry);
  return (
    <>
      <ScoreEntry defaultValue={defaultValue.entry} onPick={setEntry} />
      <Segmented chips name="scorecard_lead" label="When it goes out" options={WHEN} defaultValue={String(defaultValue.lead)} />
      {textsOff ? (
        <div className="space-y-1.5">
          {/* What's saved is kept for when texting is possible; meanwhile everything goes by email */}
          <input type="hidden" name="scorecard_channel" value={defaultValue.channel} />
          <Segmented
            name="scorecard_channel_off"
            label="How it's sent"
            options={HOW.map((o) => ({ value: o.value, label: o.label, disabled: o.value !== "email" }))}
            defaultValue="email"
          />
          <p className="text-xs text-neutral-500">{textsOff}</p>
        </div>
      ) : (
        <Segmented name="scorecard_channel" label="How it's sent" options={HOW} defaultValue={defaultValue.channel} />
      )}
      {entry.includes("refs") ? (
        <>
          <Segmented
            name="scorecard_refs"
            label="Refs get"
            options={[
              { value: "night", label: "One for the night", hint: "Sent before their first game. Captains and players always get this." },
              { value: "game", label: "One per game", hint: "Each sent that long before its game." },
            ]}
            defaultValue={defaultValue.refs}
          />
          <Segmented
            name="scorecard_playoffs"
            label="Playoff scorecards go to"
            options={[
              {
                value: "all",
                label: "All refs",
                hint: "Every ref of the season gets that night's playoff games, in case they switch. One for the night.",
              },
              { value: "assigned", label: "Specified refs", hint: "Only the refs on that night's playoff games, each with their own." },
            ]}
            defaultValue={defaultValue.playoffs}
          />
        </>
      ) : (
        <>
          <input type="hidden" name="scorecard_refs" value={defaultValue.refs} />
          <input type="hidden" name="scorecard_playoffs" value={defaultValue.playoffs} />
        </>
      )}
      <div className="space-y-1.5">
        <p className="text-sm font-medium">The link works for</p>
        <div className="flex flex-wrap items-center gap-2">
          <Stepper name="scorecard_days" label="Days" min={1} max={30} defaultValue={defaultValue.days} />
          <span className="text-sm text-neutral-500">days after the night</span>
        </div>
      </div>
    </>
  );
}
