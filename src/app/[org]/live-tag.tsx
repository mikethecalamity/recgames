"use client";

import { useSyncExternalStore } from "react";

const everyFewSeconds = (tick: () => void) => {
  const timer = setInterval(tick, 10_000);
  return () => clearInterval(timer);
};

/** LIVE from a game's start until it should be over. It goes by the clock, so it comes and goes on an open page too. */
export function LiveTag({ from, to }: { from: number; to: number }) {
  const live = useSyncExternalStore(
    everyFewSeconds,
    () => Date.now() >= from && Date.now() < to,
    () => false,
  );
  return (
    live && (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
        <span aria-hidden className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" />
        Live
      </span>
    )
  );
}
