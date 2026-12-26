"use client";

import { arrayMove } from "@dnd-kit/sortable";
import { useRef, useState } from "react";
import { SortableItem, SortableList } from "@/components/sortable";
import { Tip } from "@/components/tip";
import { columnLabel, columnsFor, sportOf, tiebreakerHelp, tiebreakerLabel, tiebreakersFor } from "@/lib/games/sports";
import type { StandingsColumn, Tiebreaker } from "@/lib/games/standings";

const small =
  "rounded-lg px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800 disabled:hover:bg-transparent";

function Info({ label, help }: { label: string; help: string }) {
  return (
    <Tip lines={[help]} align="left">
      <span
        aria-label={`What ${label} means`}
        className="flex h-5 w-5 items-center justify-center rounded-full border border-neutral-400 text-[11px] font-semibold leading-none text-neutral-500 dark:border-neutral-600"
      >
        i
      </span>
    </Tip>
  );
}

/**
 * An ordered pick from a list: rows to reorder or remove, chips to add. Posts one `name` value per row; changes save
 * at once because the form is an autosave form (hidden inputs don't fire change events, so submit it ourselves).
 */
function OrderEditor<T extends string>({
  name,
  title,
  hint,
  defaultValue,
  all,
  label,
  help,
}: {
  name: string;
  title: string;
  hint: string;
  defaultValue: T[];
  all: T[];
  label: (v: T) => string;
  help?: (v: T) => string;
}) {
  const [order, setOrder] = useState<T[]>(defaultValue);
  const root = useRef<HTMLDivElement>(null);
  const change = (next: T[]) => {
    setOrder(next);
    setTimeout(() => root.current?.closest("form")?.requestSubmit(), 50);
  };
  const move = (i: number, d: -1 | 1) => change(arrayMove(order, i, i + d));
  const left = all.filter((t) => !order.includes(t));
  return (
    <div ref={root} className="space-y-2">
      <p className="text-sm font-medium">{title}</p>
      <p className="text-xs text-neutral-500">{hint}</p>
      {order.map((t) => (
        <input key={t} type="hidden" name={name} value={t} />
      ))}
      <SortableList ids={order} onReorder={change}>
        <ol className="space-y-1">
          {order.map((t, i) => (
            <SortableItem
              key={t}
              id={t}
              label={label(t)}
              className="flex items-center gap-2 rounded-lg border border-neutral-200 py-1.5 pr-3 pl-1.5 dark:border-neutral-800"
            >
              {(grip) => (
                <>
                  {grip}
                  <span className="w-5 text-sm text-neutral-500">{i + 1}</span>
                  <span className="min-w-0 flex-1 text-sm">{label(t)}</span>
                  {help && <Info label={label(t)} help={help(t)} />}
                  <button type="button" className={small} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${label(t)} up`}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className={small}
                    disabled={i === order.length - 1}
                    onClick={() => move(i, 1)}
                    aria-label={`Move ${label(t)} down`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className={`${small} hover:text-red-600 dark:hover:text-red-400`}
                    disabled={order.length === 1}
                    onClick={() => change(order.filter((x) => x !== t))}
                    aria-label={`Remove ${label(t)}`}
                  >
                    ✕
                  </button>
                </>
              )}
            </SortableItem>
          ))}
        </ol>
      </SortableList>
      {left.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {left.map((t) => (
            // One bubble, two buttons: the name adds it, the ⓘ explains it
            <span
              key={t}
              className="inline-flex items-center gap-1 rounded-full border border-neutral-300 py-0.5 pr-1.5 pl-3 text-sm hover:border-emerald-500 dark:border-neutral-700"
            >
              <button
                type="button"
                onClick={() => change([...order, t])}
                className="py-0.5 hover:text-emerald-700 dark:hover:text-emerald-400"
              >
                + {label(t)}
              </button>
              {help && <Info label={label(t)} help={help(t)} />}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function TiebreakerEditor({ defaultValue, sport: key }: { defaultValue: Tiebreaker[]; sport: string }) {
  const sport = sportOf(key);
  return (
    <OrderEditor
      name="tiebreakers"
      title="Ranking order"
      hint="The first rule ranks the teams. Teams tied on it are split by the next, and so on."
      defaultValue={defaultValue}
      all={tiebreakersFor(sport)}
      label={(t) => tiebreakerLabel(t, sport)}
      help={(t) => tiebreakerHelp(t, sport)}
    />
  );
}

/** Which columns the public standings show, left to right. */
export function ColumnEditor({ defaultValue, sport: key }: { defaultValue: StandingsColumn[]; sport: string }) {
  const sport = sportOf(key);
  return (
    <OrderEditor
      name="standings_columns"
      title="Standings columns"
      hint="The public standings show these, left to right, after the team name."
      defaultValue={defaultValue}
      all={columnsFor(sport)}
      label={(c) => columnLabel(c, sport).label}
    />
  );
}
