"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A row that scrolls sideways (like the board tabs on a phone). When more is hidden off an
 * edge, that edge fades and shows a ‹ or › button that scrolls the row, so it's clear there's more.
 */
export function ScrollRow({ children, className = "", role }: { children: ReactNode; className?: string; role?: string }) {
  const row = useRef<HTMLElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const check = useCallback(() => {
    const el = row.current;
    if (!el) return;
    setMore({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [check]);
  const nudge = (dir: 1 | -1) => row.current?.scrollBy({ left: dir * row.current.clientWidth * 0.6, behavior: "smooth" });
  const edge = "absolute inset-y-0 flex w-10 items-center text-lg font-bold text-neutral-600 dark:text-neutral-300";
  return (
    <div className="relative min-w-0 sm:w-fit">
      <nav ref={row} role={role} onScroll={check} className={className}>
        {children}
      </nav>
      {more.left && (
        <button
          type="button"
          aria-label="Scroll left"
          onClick={() => nudge(-1)}
          className={`${edge} left-0 justify-start rounded-l-lg bg-gradient-to-r from-neutral-100 from-50% to-transparent pl-1.5 dark:from-neutral-900`}
        >
          ‹
        </button>
      )}
      {more.right && (
        <button
          type="button"
          aria-label="More tabs"
          onClick={() => nudge(1)}
          className={`${edge} right-0 justify-end rounded-r-lg bg-gradient-to-l from-neutral-100 from-50% to-transparent pr-1.5 dark:from-neutral-900`}
        >
          ›
        </button>
      )}
    </div>
  );
}
