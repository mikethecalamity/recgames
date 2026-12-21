"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PickerSheet } from "@/components/picker-sheet";
import type { NameMatch } from "@/lib/name-match";
import { mergePlayers } from "../actions";

/** Pick a duplicate of this player and fold it into this one. */
export function MergePlayer({
  orgId,
  playerId,
  playerName,
  suggestions,
  others,
}: {
  orgId: string;
  playerId: string;
  playerName: string;
  /** Likely duplicates by name, best first */
  suggestions: NameMatch[];
  /** Every other player in the organization */
  others: { slug: string; name: string }[];
}) {
  const router = useRouter();
  const [dupe, setDupe] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const dupeName = others.find((o) => o.slug === dupe)?.name;

  async function merge() {
    if (!dupe || !dupeName) return;
    if (
      !confirm(
        `Merge ${dupeName} into ${playerName}?\n\nAll of ${dupeName}'s seasons move to ${playerName}, blank info is filled in from ${dupeName}, and ${dupeName} is deleted. This can't be undone.`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    const result = await mergePlayers(orgId, playerId, dupe);
    setBusy(false);
    if (result.error) return setError(result.error);
    setDone(`Merged ${dupeName} into ${playerName}.`);
    setDupe("");
    router.refresh();
  }

  const suggested = new Set(suggestions.map((s) => s.slug));

  return (
    <div className="space-y-3 text-sm">
      {suggestions.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 dark:bg-amber-950/40">
          Possible duplicate{suggestions.length > 1 ? "s" : ""}:{" "}
          {suggestions.map((s, i) => (
            <span key={s.slug}>
              {i > 0 && ", "}
              <button type="button" onClick={() => setDupe(s.slug)} className="font-semibold underline">
                {s.name}
              </button>{" "}
              <span className="text-neutral-500">({s.reason})</span>
            </span>
          ))}
        </p>
      )}
      <p className="text-neutral-500">If the same person was added twice, merge the extra record into this one. Their seasons move here.</p>
      <div className="flex flex-wrap items-center gap-2">
        <PickerSheet
          value={dupe}
          onChange={setDupe}
          title="Choose the duplicate"
          placeholder="Choose the duplicate…"
          ariaLabel="Player to merge in"
          options={[
            ...suggestions.map((s) => ({ id: s.slug, name: s.name, hint: "Similar name" })),
            ...others.filter((o) => !suggested.has(o.slug)).map((o) => ({ id: o.slug, name: o.name })),
          ]}
          className="min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={merge}
          disabled={!dupe || busy}
          className="rounded-lg border border-neutral-300 px-4 py-2 font-medium hover:bg-neutral-100 disabled:opacity-50 dark:border-neutral-700 dark:hover:bg-neutral-800"
        >
          {busy ? "Merging…" : "Merge into this player"}
        </button>
      </div>
      {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
      {done && <p className="text-emerald-700 dark:text-emerald-400">{done}</p>}
    </div>
  );
}
