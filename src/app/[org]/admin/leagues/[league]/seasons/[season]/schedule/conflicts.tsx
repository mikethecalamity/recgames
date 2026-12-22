"use client";

import { useState, useTransition } from "react";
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
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? "A team";

  const set = (pair: [string, string], on: boolean) =>
    start(async () => {
      setError(null);
      try {
        const r = await save(pair[0], pair[1], on);
        if (r.error) return setError(r.error);
        const others = pairs.filter((p) => !same(p, pair));
        onChange(on ? [...others, pair] : others);
        if (on) {
          setA("");
          setB("");
        }
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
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
        <div className="grid gap-3 sm:grid-cols-2">
          {pick("First team", a, b, setA)}
          {pick("Second team", b, a, setB)}
        </div>
        <button type="button" className={chip} disabled={disabled || pending || !a || !b} onClick={() => set([a, b], true)}>
          {pending ? "Saving…" : "Add"}
        </button>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </details>
  );
}
