"use client";

import { useMemo, useState } from "react";
import { focusLeft, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { Card, Field, Input } from "@/components/ui";
import { isDate } from "@/lib/games/dates";
import { seasonNights, weeksUntil } from "@/lib/games/season-nights";
import { chipClass } from "../../../settings/league-venues";
import { saveSeasonDates, saveTemplateDays } from "./actions";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const show = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

type Dates = { starts: string; weeks: number; days: number[]; off: string[] };

/** Start date, game days, number of weeks and skipped dates; saves as you go and shows the resulting nights. */
export function SeasonDates({
  seasonId,
  startsOn,
  endsOn,
  weeks: initialWeeks,
  weekdays,
  blackouts,
  moved,
  playoffs,
}: {
  seasonId: string;
  startsOn: string;
  endsOn: string | null;
  /** Null until they're first saved */
  weeks: number | null;
  weekdays: number[];
  blackouts: string[];
  /** Dates Change a night touched: the ones it emptied (skipped, but their week counts) and the ones it moved games to */
  moved: string[];
  /** Playoff dates, in order */
  playoffs: string[];
}) {
  // A new season's end date decides the weeks, until someone types them (saving moves the end date to the last night)
  const [until, setUntil] = useState(initialWeeks === null ? endsOn : null);
  const fit = (next: Dates): Dates =>
    until && isDate(next.starts) && next.days.length ? { ...next, weeks: weeksUntil(next.starts, until, next.days) } : next;
  const [d, setD] = useState<Dates>(() => fit({ starts: startsOn, weeks: initialWeeks ?? 14, days: weekdays, off: blackouts }));
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState("");
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });

  const preview = useMemo(() => {
    try {
      const nights = seasonNights(d.starts, d.weeks, d.days, d.off, moved);
      // Nights games were moved to, off the pattern, stay
      const extra = moved.filter((m) => !d.off.includes(m) && !blackouts.includes(m) && !nights.some((n) => n.plays_on === m));
      return {
        nights: [...nights, ...extra.map((plays_on) => ({ plays_on, blackout: false }))].sort((a, b) =>
          a.plays_on.localeCompare(b.plays_on),
        ),
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [d, moved, blackouts]);

  async function save(next: Dates) {
    try {
      seasonNights(next.starts, next.weeks, next.days, next.off, moved);
    } catch {
      return; // not complete yet: the preview says what's missing
    }
    setStatus({ state: "saving" });
    try {
      const r = await saveSeasonDates(seasonId, { starts_on: next.starts, weeks: next.weeks, weekdays: next.days, blackouts: next.off });
      setStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
      if (!r.error) setDirty(false);
    } catch {
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }
  /** Typing waits for you to leave the box; taps save at once. */
  const type = (patch: Partial<Dates>) => {
    setD("weeks" in patch ? { ...d, ...patch } : fit({ ...d, ...patch }));
    if ("weeks" in patch) setUntil(null);
    setDirty(true);
  };
  const tap = (patch: Partial<Dates>) => {
    const next = fit({ ...d, ...patch });
    setD(next);
    void save(next);
  };

  const nights = preview.nights ?? [];
  const on = nights.flatMap((n) => (n.blackout ? [] : [n.plays_on]));
  // Allowed, as long as the regular season is over before the first playoff game
  const shared = on.filter((n) => n === playoffs[0]);
  const after = on.filter((n) => playoffs.length && n > playoffs[0]);
  const list = (dates: string[]) => new Intl.ListFormat("en").format(dates.map(show));
  const last = nights.at(-1)?.plays_on;
  const skippedCount = nights.filter((n) => n.blackout).length;
  return (
    <Card title="Dates">
      <div
        className="space-y-4"
        onBlur={(e) => {
          if (focusLeft(e) && dirty) void save(d);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date">
            <Input type="date" value={d.starts} onChange={(e) => type({ starts: e.target.value })} />
          </Field>
          <Field label="Regular-season weeks">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={52}
              value={(until && !d.days.length ? 0 : d.weeks) || ""}
              placeholder={until ? "Pick the days" : undefined}
              onChange={(e) => type({ weeks: Number(e.target.value) })}
            />
            {until && d.days.length > 0 && d.weeks === 0 && (
              <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                No game day falls before {show(until)}, the end date.
              </span>
            )}
            {last && (
              <span className="mt-1 block text-xs text-neutral-500">
                Ends {show(last)}
                {skippedCount > 0 && `, counting ${skippedCount} skipped ${skippedCount === 1 ? "date" : "dates"}`}
              </span>
            )}
          </Field>
        </div>
        <GameDays days={d.days} onChange={(days) => tap({ days })} />
        <div className="space-y-2">
          <p className="text-sm font-medium">Skipped dates</p>
          <p className="text-xs text-neutral-500">
            Holidays and nights you don&apos;t play. They stay on the schedule with no games, and a skipped week doesn&apos;t count toward
            the weeks above.
          </p>
          {d.off.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {[...d.off].sort().map((x) => (
                <li key={x} className="flex items-center rounded-full border border-neutral-300 pl-3 text-sm dark:border-neutral-700">
                  {show(x)}
                  <TrashButton label={`Remove ${show(x)}`} onClick={() => tap({ off: d.off.filter((y) => y !== x) })} />
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center gap-2">
            <Input type="date" value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Add a skipped date" />
            <button
              type="button"
              disabled={!isDate(adding) || d.off.includes(adding)}
              onClick={() => {
                tap({ off: [...d.off, adding] });
                setAdding("");
              }}
              className="shrink-0 rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              Skip
            </button>
          </div>
        </div>
      </div>
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-medium">Play dates{nights.length ? ` (${nights.filter((n) => !n.blackout).length})` : ""}</p>
          <StatusText status={status} />
        </div>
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
                {!n.blackout && <span className="text-neutral-500">{nights.slice(0, i + 1).filter((x) => !x.blackout).length} </span>}
                {show(n.plays_on)}
              </li>
            ))}
          </ol>
        )}
        {shared.length > 0 && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            {list(shared)} has playoffs too. That works if its regular games are over before the first playoff game.
          </p>
        )}
        {after.length > 0 && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            {list(after)} {after.length === 1 ? "comes" : "come"} after the playoffs start on {show(playoffs[0])}. Playoffs have to wait for
            the last regular game, so move them, or drop {after.length === 1 ? "this date" : "these dates"}.
          </p>
        )}
      </div>
    </Card>
  );
}

function GameDays({ days, onChange }: { days: number[]; onChange: (days: number[]) => void }) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Game days</p>
      <div className="grid max-w-sm grid-cols-7 gap-1.5">
        {WEEKDAYS.map((label, i) => {
          const on = days.includes(i);
          return (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              aria-label={label}
              title={label}
              onClick={() => onChange(on ? days.filter((x) => x !== i) : [...days, i].sort())}
              className={`${chipClass(on)} !px-0 text-center`}
            >
              {label.slice(0, 2)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A template's game days and number of weeks; the dates come with each season's start date. */
export function TemplateDays({ seasonId, weeks: savedWeeks, weekdays }: { seasonId: string; weeks: number; weekdays: number[] }) {
  const [weeks, setWeeks] = useState(savedWeeks);
  const [days, setDays] = useState(weekdays);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  async function save(next: { weeks: number; weekdays: number[] }) {
    setStatus({ state: "saving" });
    try {
      const r = await saveTemplateDays(seasonId, next);
      setStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
    } catch {
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }
  return (
    <Card title="Dates">
      <GameDays
        days={days}
        onChange={(next) => {
          setDays(next);
          void save({ weeks, weekdays: next });
        }}
      />
      <Field label="Regular-season weeks">
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={52}
          value={weeks || ""}
          onChange={(e) => setWeeks(Number(e.target.value))}
          onBlur={() => void save({ weeks, weekdays: days })}
        />
      </Field>
      <StatusText status={status} />
    </Card>
  );
}
