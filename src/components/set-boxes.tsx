"use client";

import { inputClass } from "./autosave";

/** Under boxes that are locked */
export const NOT_NEEDED = "Already won, so the rest isn't needed.";

/** A row per set with a box for each team, the team names bottom-aligned over their boxes however long they are. */
export function SetBoxes({
  home,
  away,
  rows,
  setWord,
  disabled,
  open = rows.length,
  onChange,
}: {
  home: string;
  away: string;
  rows: [string, string][];
  setWord: string;
  disabled?: boolean;
  /** The rows past this one aren't needed (openRows): empty and locked */
  open?: number;
  onChange: (rows: [string, string][]) => void;
}) {
  const one = rows.length === 1;
  return (
    <div className="grid grid-cols-[52px_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2 gap-y-2">
      <span className="self-end text-xs text-neutral-500 capitalize">{one ? "" : setWord}</span>
      {[home, away].map((team, i) => (
        <span key={i} className="self-end text-center text-sm font-semibold break-words">
          {team}
        </span>
      ))}
      {rows.map((row, n) => (
        <div key={n} className="contents">
          <span className="text-center text-sm text-neutral-500">{one ? "Score" : n + 1}</span>
          {[home, away].map((team, side) => (
            <input
              key={side}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              autoComplete="off"
              aria-label={one ? `${team} score` : `${team}, ${setWord} ${n + 1}`}
              value={n < open ? row[side] : ""}
              placeholder={n < open ? undefined : "–"}
              disabled={disabled || n >= open}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, "");
                onChange(rows.map((r, i) => (i === n ? (side ? [r[0], v] : [v, r[1]]) : r)));
              }}
              // Over 16px, so phones don't zoom in on focus
              className={`${inputClass} h-12 w-full min-w-0 text-center text-xl font-semibold tabular-nums ${n < open ? "" : "bg-neutral-100! dark:bg-neutral-800!"}`}
            />
          ))}
        </div>
      ))}
      {open < rows.length && <p className="col-span-full text-center text-xs text-neutral-500">{NOT_NEEDED}</p>}
    </div>
  );
}
