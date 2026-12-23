"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

const DEFAULT_SIZES = [10, 25, 50, 100];

/**
 * Client-side paging for a list: the first page size by default (10). The page-size
 * menu only shows when there are more items in total than that.
 */
export function usePager<T>(items: T[], total: number = items.length, SIZES: number[] = DEFAULT_SIZES) {
  const [picked, setPicked] = useState<number | null>(null);
  const size = picked ?? SIZES[0];
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages - 1); // e.g. a search shrank the list
  const shown = items.slice(current * size, current * size + size);

  const controls =
    total <= SIZES[0] && pages <= 1 ? null : (
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-500">
        {total > SIZES[0] ? (
          <label className="flex items-center gap-2">
            Show
            <select
              value={size}
              onChange={(e) => {
                setPicked(Number(e.target.value));
                setPage(0);
              }}
              className="rounded-lg border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-900"
            >
              {SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            per page
          </label>
        ) : (
          <span />
        )}
        {pages > 1 && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage(current - 1)}
              disabled={current === 0}
              className="rounded-lg px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800"
            >
              ‹ Prev
            </button>
            {Array.from({ length: pages }, (_, i) => i)
              // First, last, and the pages around the current one
              .filter((i) => i === 0 || i === pages - 1 || Math.abs(i - current) <= 1)
              .map((i, n, list) => (
                <span key={i} className="flex items-center">
                  {n > 0 && i - list[n - 1] > 1 && <span className="px-1">…</span>}
                  <button
                    type="button"
                    onClick={() => setPage(i)}
                    aria-current={i === current ? "page" : undefined}
                    className={`min-w-8 rounded-lg px-2 py-1 ${
                      i === current
                        ? "bg-neutral-200 font-semibold text-neutral-900 dark:bg-neutral-700 dark:text-white"
                        : "hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    }`}
                  >
                    {i + 1}
                  </button>
                </span>
              ))}
            <button
              type="button"
              onClick={() => setPage(current + 1)}
              disabled={current >= pages - 1}
              className="rounded-lg px-2 py-1 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800"
            >
              Next ›
            </button>
          </div>
        )}
      </div>
    );
  return { shown, controls, resetPage: () => setPage(0) };
}

const FEWEST = 5;

/**
 * A server-rendered list, paged: the newest 5 by default, with a menu for more per page. `beside`: the id of something to
 * its left on a wide screen; the list then starts with as many as reach down to the bottom of it.
 */
export function PagedList({ items, className = "space-y-2", beside }: { items: ReactNode[]; className?: string; beside?: string }) {
  const list = useRef<HTMLUListElement>(null);
  const [first, setFirst] = useState(FEWEST);
  // Once someone pages or picks a size, it stays as it is
  const used = useRef(false);
  useEffect(() => {
    const other = beside && document.getElementById(beside);
    if (!other) return;
    const measure = () => {
      if (used.current) return;
      const row = list.current?.firstElementChild?.getBoundingClientRect();
      const next = list.current?.children[1]?.getBoundingClientRect();
      if (!row || !next) return;
      const box = other.getBoundingClientRect();
      // Stacked on a phone: nothing to fill. The menu under the list takes about 3rem
      setFirst(box.right > row.left ? FEWEST : Math.max(FEWEST, Math.floor((box.bottom - row.top - 48) / (next.top - row.top))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(other);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [beside]);
  const { shown, controls } = usePager(items, items.length, [first, ...[5, 10, 25, 50].filter((n) => n > first)]);
  return (
    <>
      <ul ref={list} className={className}>
        {shown}
      </ul>
      {controls && <div onClickCapture={() => (used.current = true)}>{controls}</div>}
    </>
  );
}
