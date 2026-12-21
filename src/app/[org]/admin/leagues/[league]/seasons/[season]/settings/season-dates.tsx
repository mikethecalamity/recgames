"use client";

import { useMemo, useState } from "react";
import { StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { Card, Field, Input } from "@/components/ui";
import { isDate } from "@/lib/games/dates";
import { seasonNights } from "@/lib/games/season-nights";
import { chipClass } from "../../../settings/league-venues";
import { saveSeasonDates } from "./actions";

const OFTEN = [
  [7, "Every week"],
  [14, "Every 2 weeks"],
  [1, "Every day"],
] as const;

const show = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** Start, end, how often it plays and the days off. Shows the resulting nights; Save rebuilds them. */
export function SeasonDates({
  seasonId,
  startsOn,
  endsOn,
  everyDays,
  blackouts: initial,
}: {
  seasonId: string;
  startsOn: string;
  endsOn: string;
  everyDays: number;
  blackouts: string[];
}) {
  const [starts, setStarts] = useState(startsOn);
  const [ends, setEnds] = useState(endsOn);
  const [every, setEvery] = useState(everyDays);
  const [off, setOff] = useState(initial);
  const [adding, setAdding] = useState("");
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });

  const preview = useMemo(() => {
    try {
      return { nights: seasonNights(starts, ends, every, off) };
    } catch (e) {
      return { error: starts || ends ? (e as Error).message : null };
    }
  }, [starts, ends, every, off]);

  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setStatus({ state: "idle" });
    };

  async function save() {
    setStatus({ state: "saving" });
    try {
      const r = await saveSeasonDates(seasonId, { starts_on: starts, ends_on: ends, every_days: every, blackouts: off });
      setStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
    } catch {
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }

  const often = OFTEN.some(([n]) => n === every) ? OFTEN : [...OFTEN, [every, `Every ${every} days`] as const];
  const nights = preview.nights ?? [];
  return (
    <Card title="Dates">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First night">
          <Input type="date" value={starts} onChange={(e) => edit(setStarts)(e.target.value)} />
        </Field>
        <Field label="Last night">
          <Input type="date" value={ends} onChange={(e) => edit(setEnds)(e.target.value)} />
        </Field>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">How often it plays</p>
        <div className="flex flex-wrap gap-2">
          {often.map(([n, label]) => (
            <button key={n} type="button" aria-pressed={every === n} onClick={() => edit(setEvery)(n)} className={chipClass(every === n)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Days off</p>
        <p className="text-xs text-neutral-500">Holidays and weeks you don&apos;t play. They stay on the list with no games.</p>
        {off.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {[...off].sort().map((d) => (
              <li key={d} className="flex items-center rounded-full border border-neutral-300 pl-3 text-sm dark:border-neutral-700">
                {show(d)}
                <TrashButton label={`Remove ${show(d)}`} onClick={() => edit(setOff)(off.filter((x) => x !== d))} />
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-center gap-2">
          <Input type="date" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Add a day off" />
          <button
            type="button"
            disabled={!isDate(adding) || off.includes(adding)}
            onClick={() => {
              edit(setOff)([...off, adding]);
              setAdding("");
            }}
            className="shrink-0 rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
          >
            Add
          </button>
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Play dates{nights.length ? ` (${nights.filter((n) => !n.blackout).length})` : ""}</p>
        {preview.error ? (
          <p className="text-sm text-neutral-500">{preview.error}</p>
        ) : (
          <ol className="flex flex-wrap gap-2 text-sm">
            {nights.map((n, i) => (
              <li
                key={n.plays_on}
                className={`rounded-lg border px-2 py-1 ${
                  n.blackout
                    ? "border-dashed border-neutral-300 text-neutral-400 line-through dark:border-neutral-700"
                    : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                <span className="text-neutral-500">{i + 1}</span> {show(n.plays_on)}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <StatusText status={status} />
        <button
          type="button"
          onClick={save}
          disabled={status.state === "saving" || !nights.length}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {status.state === "saving" ? "Saving…" : "Save dates"}
        </button>
      </div>
    </Card>
  );
}
