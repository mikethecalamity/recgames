"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { AddButton, focusLeft, StatusText, type RowStatus } from "@/components/autosave";
import { Field, Select } from "@/components/ui";
import type { Team } from "@/lib/games/season-build";

const chip =
  "rounded-full border border-neutral-300 px-3 py-1 text-xs font-medium transition hover:border-emerald-500 disabled:opacity-50 dark:border-neutral-700";
const same = (x: [string, string], y: [string, string]) => (x[0] === y[0] && x[1] === y[1]) || (x[0] === y[1] && x[1] === y[0]);

export function TeamConflicts({
  teams,
  pairs,
  fromPlayers,
  disabled,
  save,
  onChange,
}: {
  teams: Team[];
  /** Added here */
  pairs: [string, string][];
  /** Worked out from player rules: listed, not removable */
  fromPlayers: [string, string][];
  disabled: boolean;
  save: (a: string, b: string, on: boolean) => Promise<{ error?: string }>;
  onChange: (pairs: [string, string][]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const boxes = useRef<HTMLDivElement>(null);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  const [pending, start] = useTransition();
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? "A team";

  // The page counts the pair right away, so pressing Improve straight from the boxes uses it; it's put back if the save fails
  const set = (pair: [string, string], on: boolean) => {
    const others = pairs.filter((p) => !same(p, pair));
    onChange(on ? [...others, pair] : others);
    start(async () => {
      let error: string | undefined;
      try {
        ({ error } = await save(pair[0], pair[1], on));
      } catch {
        error = "Couldn't reach the server. Check your connection and try again.";
      }
      setStatus(error ? { state: "error", error } : { state: "saved" });
      if (!error) return;
      onChange(pairs);
      if (on) {
        setA(pair[0]);
        setB(pair[1]);
        setAdding(true);
      }
    });
  };
  const leave = () => {
    if (!a || !b || pending) return;
    setAdding(false);
    setA("");
    setB("");
    set([a, b], true);
  };
  // Safari doesn't move focus when a button is tapped, so a tap outside the boxes counts as leaving them too
  useEffect(() => {
    if (!adding) return;
    const tap = (e: PointerEvent) => !boxes.current?.contains(e.target as Node) && leave();
    document.addEventListener("pointerdown", tap);
    return () => document.removeEventListener("pointerdown", tap);
  });
  const pick = (label: string, value: string, other: string, change: (v: string) => void) => (
    <Field label={label}>
      <Select value={value} disabled={disabled || pending} onChange={(e) => change(e.target.value)}>
        <option value="">Pick a team</option>
        {teams
          .filter((t) => t.id !== other)
          .map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
      </Select>
    </Field>
  );

  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">
        Team conflicts{pairs.length + fromPlayers.length > 0 && ` (${pairs.length + fromPlayers.length})`}
      </summary>
      <div className="mt-2 space-y-3">
        <p className="text-xs text-neutral-500">
          These teams never play at the same time, unless they play each other. For a coach or player on two teams.
        </p>
        <ul className="space-y-1 text-sm">
          {pairs.map((p) => (
            <li key={p.join()} className="flex items-center justify-between gap-2">
              <span>
                {name(p[0])} and {name(p[1])}
              </span>
              <button type="button" className={chip} disabled={disabled || pending} onClick={() => set(p, false)}>
                Remove
              </button>
            </li>
          ))}
          {fromPlayers.map((p) => (
            <li key={`player ${p.join()}`}>
              {name(p[0])} and {name(p[1])}
              <span className="block text-xs text-neutral-500">From a player rule about people on these rosters.</span>
            </li>
          ))}
        </ul>
        {adding ? (
          <div ref={boxes} className="grid gap-3 sm:grid-cols-2" onBlur={(e) => focusLeft(e) && leave()}>
            {pick("First team", a, b, setA)}
            {pick("Second team", b, a, setB)}
          </div>
        ) : (
          !disabled &&
          !pending && (
            <AddButton
              onClick={() => {
                setStatus({ state: "idle" });
                setAdding(true);
              }}
            >
              Conflict
            </AddButton>
          )
        )}
        {adding && a && b && !pending && <p className="text-xs text-neutral-500">Tap anywhere outside the boxes to save.</p>}
        <div role="status">
          <StatusText status={pending ? { state: "saving" } : status} />
        </div>
      </div>
    </details>
  );
}
