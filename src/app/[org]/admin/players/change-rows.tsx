"use client";

import type { PlayerChanges } from "@/lib/player-import";

/** One player's changes in the import preview, each with its own approve checkbox. */
export function ChangeRows({
  player,
  rejected,
  onToggle,
}: {
  player: PlayerChanges;
  /** Unticked changes as "<slug>|<change key>" */
  rejected: Set<string>;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="space-y-1">
      {player.changes.map((c) => {
        const id = `${player.slug}|${c.key}`;
        const on = !rejected.has(id);
        return (
          <label key={c.key} className={`flex cursor-pointer items-start gap-2 ${on ? "" : "text-neutral-500"}`}>
            <input
              type="checkbox"
              checked={on}
              onChange={() => onToggle(id)}
              aria-label={`Apply ${c.label} change for ${player.name}`}
              className="mt-1 h-4 w-4 shrink-0 accent-emerald-600"
            />
            <span className="w-16 shrink-0 text-neutral-500">{c.label}</span>
            <span className="min-w-0 break-words">
              {c.before ? (
                <span
                  className={`rounded px-1 ${on ? "bg-red-100 text-red-700 line-through dark:bg-red-950 dark:text-red-300" : "text-neutral-800 dark:text-neutral-200"}`}
                >
                  {c.before}
                </span>
              ) : (
                <span className="text-neutral-400">(blank)</span>
              )}{" "}
              →{" "}
              <span
                className={`rounded px-1 ${on ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "line-through"}`}
              >
                {c.after}
              </span>
              {!on && <span className="ml-2 whitespace-nowrap text-xs text-neutral-500">keeping current</span>}
            </span>
          </label>
        );
      })}
    </div>
  );
}
