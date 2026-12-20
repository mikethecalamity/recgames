"use client";

import { useRef, useState } from "react";
import { TIEBREAKER_LABELS, TIEBREAKERS, type Tiebreaker } from "@/lib/games/standings";

const small =
  "rounded-lg px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800 disabled:hover:bg-transparent";

/**
 * Tiebreakers in the order they apply. Posts one `tiebreakers` value per row; changes save at once
 * because the form is an autosave form (hidden inputs don't fire change events, so submit it ourselves).
 */
export function TiebreakerEditor({ defaultValue }: { defaultValue: Tiebreaker[] }) {
  const [order, setOrder] = useState<Tiebreaker[]>(defaultValue);
  const root = useRef<HTMLDivElement>(null);
  const change = (next: Tiebreaker[]) => {
    setOrder(next);
    setTimeout(() => root.current?.closest("form")?.requestSubmit(), 50);
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...order];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    change(next);
  };
  const left = TIEBREAKERS.filter((t) => !order.includes(t));
  return (
    <div ref={root} className="space-y-2">
      <p className="text-sm font-medium">Tiebreaker order</p>
      <p className="text-xs text-neutral-500">Teams level on wins are split by the first rule, then the next, and so on.</p>
      {order.map((t) => (
        <input key={t} type="hidden" name="tiebreakers" value={t} />
      ))}
      <ol className="space-y-1">
        {order.map((t, i) => (
          <li key={t} className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-1.5 dark:border-neutral-800">
            <span className="w-5 text-sm text-neutral-500">{i + 1}</span>
            <span className="min-w-0 flex-1 text-sm">{TIEBREAKER_LABELS[t]}</span>
            <button
              type="button"
              className={small}
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label={`Move ${TIEBREAKER_LABELS[t]} up`}
            >
              ↑
            </button>
            <button
              type="button"
              className={small}
              disabled={i === order.length - 1}
              onClick={() => move(i, 1)}
              aria-label={`Move ${TIEBREAKER_LABELS[t]} down`}
            >
              ↓
            </button>
            <button
              type="button"
              className={`${small} hover:text-red-600 dark:hover:text-red-400`}
              disabled={order.length === 1}
              onClick={() => change(order.filter((x) => x !== t))}
              aria-label={`Remove ${TIEBREAKER_LABELS[t]}`}
            >
              ✕
            </button>
          </li>
        ))}
      </ol>
      {left.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {left.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => change([...order, t])}
              className="rounded-full border border-neutral-300 px-3 py-1 text-sm hover:border-emerald-500 hover:bg-emerald-50 dark:border-neutral-700 dark:hover:bg-emerald-950/40"
            >
              + {TIEBREAKER_LABELS[t]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
