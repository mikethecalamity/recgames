"use client";

import { useEffect, useRef, useState } from "react";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";
import { LEADS, REMINDS, type ScorecardSettings } from "@/lib/games/scorecard-send";
import { ScoreEntry } from "./score-entry";

const HOW = [
  { value: "text", label: "Text", hint: "A text. Anyone with no phone gets an email." },
  { value: "email", label: "Email", hint: "Email only, never a text." },
  { value: "both", label: "Both", hint: "A text and an email, each to whoever has that contact." },
];

/** The scorecard settings, the same on the league and on a season that changes them. `textsOff`: why nobody can be texted. */
export function ScorecardFields({
  defaultValue,
  textsOff,
  refs,
}: {
  defaultValue: ScorecardSettings;
  textsOff: string | null;
  /** The league has refs */
  refs: boolean;
}) {
  const [entry, setEntry] = useState(defaultValue.entry);
  return (
    <>
      <ScoreEntry defaultValue={defaultValue.entry} onPick={setEntry} refs={refs} />
      <StopSlider
        name="scorecard_lead"
        label="When it goes out"
        stops={LEADS}
        defaultValue={defaultValue.lead}
        tick={(min) => (min ? leadLabel(min) : "0")}
        text={(min) => (min ? `${leadLabel(min)} before their first game` : "At their first game")}
      />
      <div>
        <StopSlider
          name="scorecard_remind"
          label="Remind them if scores are missing"
          stops={REMINDS}
          defaultValue={defaultValue.remind}
          tick={(h) => `${h} hr`}
          text={(h) => `${h} hr after their last game`}
        />
        <p className="text-xs text-neutral-500">Once a night, the same way the scorecard is sent. Never between 9 PM and 8 AM.</p>
      </div>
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

const leadLabel = (min: number) => (min >= 60 ? `${min / 60} hr` : `${min} min`);

/** A slider with a stop for each of a few numbers. Saves once it's been still for a moment. */
function StopSlider({
  name,
  label,
  stops,
  defaultValue,
  tick,
  text: say,
}: {
  name: string;
  label: string;
  stops: readonly number[];
  defaultValue: number;
  /** Under each stop */
  tick: (n: number) => string;
  /** What the picked one means */
  text: (n: number) => string;
}) {
  const [at, setAt] = useState(Math.max(0, stops.indexOf(defaultValue)));
  const slider = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = (i: number) => {
    setAt(i);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => slider.current?.form?.requestSubmit(), 500);
  };
  const text = say(stops[at]);
  return (
    <div className="max-w-md space-y-1">
      <p className="text-sm font-medium">
        {label}: <span className="text-emerald-700 dark:text-emerald-400">{text}</span>
      </p>
      <input type="hidden" name={name} value={stops[at]} />
      <input
        ref={slider}
        type="range"
        min={0}
        max={stops.length - 1}
        value={at}
        onChange={(e) => pick(Number(e.target.value))}
        aria-label={label}
        aria-valuetext={text}
        className="block h-10 w-full cursor-pointer accent-emerald-600"
      />
      {/* Each centered under its stop, the thumb being 1rem wide; the two ends line up with the track instead, so they don't stick out */}
      <div className="flex justify-between px-2" aria-hidden>
        {stops.map((l, i) => (
          <span
            key={l}
            className={`flex w-0 ${i === 0 ? "-ml-3 justify-start" : i === stops.length - 1 ? "-mr-3 justify-end" : "justify-center"}`}
          >
            <span
              // Keeps the slider focused, so leaving it doesn't save the old stop first
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
              className={`-mt-2 cursor-pointer whitespace-nowrap px-1 py-2 text-xs ${i === at ? "font-semibold text-emerald-700 dark:text-emerald-400" : "text-neutral-500"}`}
            >
              {tick(l)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}
