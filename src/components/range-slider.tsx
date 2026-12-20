"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

type Thumb = "lo" | "hi";

/**
 * Two-thumb slider over whole numbers. Drag either thumb or tap the track; arrow keys work too.
 * onChange fires while dragging; the optional onCommit once when the drag (or key press) ends.
 */
export function RangeSlider({
  min,
  max,
  value,
  onChange,
  onCommit,
  label,
  tickLabel,
}: {
  min: number;
  max: number;
  value: [number, number];
  onChange: (value: [number, number]) => void;
  onCommit?: (value: [number, number]) => void;
  label: string;
  /** Names instead of numbers (e.g. seasons): a dot on the track for each, and only the two ends named below */
  tickLabel?: (n: number) => string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const current = useRef(value);
  const dragging = useRef<{ thumb: Thumb | null } | null>(null);
  // Follow the saved value, except mid-drag when this slider owns it
  useLayoutEffect(() => {
    if (!dragging.current) current.current = value;
  });
  const [active, setActive] = useState<Thumb | null>(null);
  const [lo, hi] = value;
  const span = Math.max(1, max - min);
  const pct = (v: number) => ((v - min) / span) * 100;

  const valueAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    return Math.round(min + f * span);
  };
  const move = (thumb: Thumb, v: number) => {
    const [a, b] = current.current;
    const next: [number, number] = thumb === "lo" ? [Math.min(v, b), b] : [a, Math.max(v, a)];
    if (next[0] !== a || next[1] !== b) {
      current.current = next;
      onChange(next);
    }
  };
  // Which thumb a tap at v grabs; when both sit together, wait to see which way the drag goes
  const pick = (v: number): Thumb | null => {
    const [a, b] = current.current;
    if (a === b) return v < a ? "lo" : v > b ? "hi" : null;
    return Math.abs(v - a) <= Math.abs(v - b) && v <= b ? "lo" : "hi";
  };

  function down(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const v = valueAt(e.clientX);
    const thumb = pick(v);
    dragging.current = { thumb };
    setActive(thumb);
    if (thumb) move(thumb, v);
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    const d = dragging.current;
    if (!d) return;
    const v = valueAt(e.clientX);
    if (!d.thumb) {
      d.thumb = pick(v);
      setActive(d.thumb);
    }
    if (d.thumb) move(d.thumb, v);
  }
  function up() {
    if (!dragging.current) return;
    dragging.current = null;
    setActive(null);
    onCommit?.(current.current);
  }
  function key(thumb: Thumb, e: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    const edge = e.key === "Home" ? min : e.key === "End" ? max : null;
    if (step === undefined && edge === null) return;
    e.preventDefault();
    const now = thumb === "lo" ? current.current[0] : current.current[1];
    move(thumb, Math.min(max, Math.max(min, edge ?? now + step!)));
    onCommit?.(current.current);
  }

  const ticks = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const showAll = !tickLabel && ticks.length <= 12;

  return (
    <div className="select-none px-3">
      <div
        ref={track}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={up}
        onPointerCancel={up}
        className="relative h-10 cursor-pointer touch-none"
      >
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-neutral-200 dark:bg-neutral-700" />
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-emerald-600"
          style={{ left: `${pct(lo)}%`, width: `${pct(hi) - pct(lo)}%` }}
        />
        {tickLabel &&
          ticks.map((n) => (
            <span
              key={n}
              title={tickLabel(n)}
              className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                n >= lo && n <= hi ? "bg-emerald-600" : "bg-neutral-300 dark:bg-neutral-600"
              }`}
              style={{ left: `${pct(n)}%` }}
            />
          ))}
        {(["lo", "hi"] as const).map((t) => {
          const v = t === "lo" ? lo : hi;
          return (
            <div
              key={t}
              role="slider"
              tabIndex={0}
              aria-label={`${label}: ${t === "lo" ? "first" : "last"}`}
              aria-valuemin={min}
              aria-valuemax={max}
              aria-valuenow={v}
              onKeyDown={(e) => key(t, e)}
              className={`absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-600 bg-white shadow transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:bg-neutral-900 ${
                active === t ? "scale-125" : ""
              }`}
              style={{ left: `${pct(v)}%`, zIndex: t === "lo" && lo === max ? 2 : 1 }}
            />
          );
        })}
      </div>
      <div className="relative h-4 text-xs text-neutral-500" aria-hidden>
        {ticks
          .filter((n) => showAll || n === min || n === max)
          .map((n) => (
            <span
              key={n}
              // Long names at the ends sit inside the edges
              className={`absolute whitespace-nowrap ${
                tickLabel ? (n === min ? "-translate-x-3" : "-translate-x-[calc(100%-0.75rem)]") : "-translate-x-1/2"
              } ${n >= lo && n <= hi ? "font-medium text-emerald-700 dark:text-emerald-400" : ""}`}
              style={{ left: `${pct(n)}%` }}
            >
              {tickLabel ? tickLabel(n) : n}
            </span>
          ))}
      </div>
    </div>
  );
}
