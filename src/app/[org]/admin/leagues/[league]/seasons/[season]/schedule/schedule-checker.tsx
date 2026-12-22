"use client";

import { useEffect, useRef } from "react";
import { Card } from "@/components/ui";
import { scheduleGrids, type Cell, type Grid } from "@/lib/games/schedule-checker";
import type { Game, Setup } from "@/lib/games/season-build";

const stuck = "sticky left-0 z-10 border-r border-neutral-200 bg-white py-1 pr-2 text-left dark:border-neutral-800 dark:bg-neutral-950";

const why = (grid: Grid, cell: Cell, col: number) => {
  if (grid.title === "Summary" && col >= 4) return "3 or more in a row";
  if (grid.pairs) return `Meet ${cell.flag} often than other pairs`;
  return cell.flag === "more" ? "More than an even share" : "Less than an even share";
};

const status = ({ off, pairs }: Grid) => {
  if (!off) return "Even";
  return pairs ? `${off} ${off === 1 ? "pair is" : "pairs are"} off` : `${off} ${off === 1 ? "count is" : "counts are"} off`;
};

/** A number that lights up briefly when it changes; without a fade for reduced motion. */
function Count({ n }: { n: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef(n);
  useEffect(() => {
    if (last.current === n) return;
    last.current = n;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current?.animate(
      [{ backgroundColor: "rgb(16 185 129 / 0.45)" }, { backgroundColor: "rgb(16 185 129 / 0)" }],
      // One step holds the colour, then drops it
      { duration: 1500, easing: still ? "steps(1, end)" : "ease-in" },
    );
  }, [n]);
  return (
    <span ref={ref} className="inline-block min-w-5 rounded">
      {n}
    </span>
  );
}

export function ScheduleChecker({ setup, games }: { setup: Setup; games: Game[] }) {
  if (!games.length) return null;
  return (
    <Card>
      <details open className="space-y-4">
        <summary className="cursor-pointer text-lg font-semibold">Schedule checker</summary>
        <p className="text-xs text-neutral-500">▲ too many · ▼ too few</p>
        {scheduleGrids(setup, games).map((grid) => (
          <section key={grid.title} className="space-y-1">
            <h3 className="text-sm font-semibold">{grid.title}</h3>
            <p className={`text-xs ${grid.off ? "font-medium text-amber-700 dark:text-amber-400" : "text-neutral-500"}`}>{status(grid)}</p>
            {/* relative: keeps the screen-reader text inside the scroll box, so the page never scrolls sideways */}
            <div className="relative overflow-x-auto">
              <table aria-label={grid.title} className="border-separate border-spacing-0 whitespace-nowrap text-sm tabular-nums">
                <thead className="text-xs text-neutral-500">
                  <tr>
                    <th scope="col" className={`${stuck} font-medium`}>
                      Team
                    </th>
                    {grid.cols.map((c, i) => (
                      <th key={i} scope="col" title={c.title} className="px-0.5 py-1 text-center font-medium">
                        <span className={`mx-auto block ${grid.pairs ? "w-12 truncate" : "min-w-8"}`}>{c.label}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grid.rows.map((r) => (
                    <tr key={r.id}>
                      <th scope="row" className={`${stuck} border-t font-normal`}>
                        <span title={r.name} className="block w-28 truncate sm:w-36">
                          {r.name}
                        </span>
                      </th>
                      {r.cells.map((cell, i) => (
                        <td
                          key={i}
                          title={cell.flag ? why(grid, cell, i) : cell.self ? "Total games" : undefined}
                          className={`relative border-t border-neutral-200 px-3 py-1 text-center dark:border-neutral-800 ${
                            cell.flag
                              ? "bg-amber-100 font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-300"
                              : cell.self
                                ? "bg-neutral-100 font-medium dark:bg-neutral-800"
                                : ""
                          }`}
                        >
                          <Count n={cell.n} />
                          {/* In the padding, so a mark appearing doesn't move anything */}
                          <span aria-hidden className="absolute inset-y-0 right-0.5 flex items-center text-[9px]">
                            {cell.flag === "more" ? "▲" : cell.flag === "fewer" ? "▼" : ""}
                          </span>
                          {cell.flag && <span className="sr-only">, {why(grid, cell, i)}</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </details>
    </Card>
  );
}
