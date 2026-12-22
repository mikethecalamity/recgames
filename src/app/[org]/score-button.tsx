"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ComponentProps } from "react";
import type { GameCard as Card } from "./admin/leagues/[league]/seasons/[season]/scores/game-card";

// Loaded on the first press: nobody else needs it
const GameCard = dynamic(() => import("./admin/leagues/[league]/seasons/[season]/scores/game-card").then((m) => m.GameCard), {
  loading: () => <li className="py-3 text-center text-sm text-neutral-500">Loading…</li>,
});

/** An admin's "Add score" / "Edit score": the Scores page's own box, opened under the game. */
export function ScoreButton({ scored, ...card }: ComponentProps<typeof Card> & { scored: boolean }) {
  const [open, setOpen] = useState(false);
  const [updating, start] = useTransition();
  const router = useRouter();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${open ? "Close" : scored ? "Edit score" : "Add score"}: ${card.home} vs ${card.away}`}
        disabled={updating}
        onClick={() => setOpen(!open)}
        className={`min-h-9 rounded-full border px-4 text-sm font-semibold transition disabled:opacity-50 ${
          scored || open
            ? "border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            : "border-emerald-600 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
        }`}
      >
        {updating ? "Updating…" : open ? "Close" : scored ? "Edit score" : "Add score"}
      </button>
      {open && (
        <ul data-editing className="w-full border-t border-neutral-200 text-left dark:border-neutral-800">
          <GameCard
            {...card}
            onSaved={() => {
              setOpen(false);
              start(() => router.refresh());
            }}
          />
        </ul>
      )}
    </>
  );
}
