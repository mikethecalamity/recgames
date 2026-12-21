"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Sponsor } from "@/lib/sponsors";
import { tileClass, tilesPerRow } from "@/lib/sponsor-tile";

/**
 * Sponsor logos at the bottom of a page. Phones: one column, full-width tiles.
 * Wider screens: same-size tiles in centered, evenly split rows that fit the page.
 */
export function SponsorStrip({ sponsors }: { sponsors: Sponsor[] }) {
  const list = useRef<HTMLUListElement>(null);
  const [perRow, setPerRow] = useState(sponsors.length);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => setPerRow(tilesPerRow(sponsors.length, el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sponsors.length]);

  if (!sponsors.length) return null;
  // Each tile takes an equal share of its row, up to 28rem
  const tileWidth = `min(28rem, calc((100% - ${(perRow - 1) * 0.75}rem) / ${perRow}))`;

  return (
    <section aria-label="Sponsors" className="space-y-3 pt-4 full:space-y-1 full:pt-2">
      <h2 className="text-center text-xs font-semibold uppercase tracking-wide text-neutral-500">Sponsors</h2>
      <ul ref={list} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
        {sponsors.map((s) => {
          const logo = (
            // eslint-disable-next-line @next/next/no-img-element -- storage URL
            <img src={s.logoUrl} alt={s.name} className="h-full w-full object-contain" />
          );
          // Phones: full width. Wider screens: tileWidth
          const box = `flex h-24 w-full items-center justify-center rounded-xl border p-3 sm:aspect-[5/2] sm:h-auto ${tileClass(s.tile)}`;
          return (
            <li key={s.id} className="sm:w-(--tile) full:w-48!" style={{ "--tile": tileWidth } as CSSProperties}>
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer sponsored" title={s.name} className={`${box} transition hover:shadow-md`}>
                  {logo}
                </a>
              ) : (
                <div title={s.name} className={box}>
                  {logo}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
