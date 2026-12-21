"use client";

import { useState, useTransition } from "react";
import { PickerSheet } from "@/components/picker-sheet";
import { setMyPlayer } from "./my-player-actions";

/** "Also a player": the signed-in admin's own player record. It's only a note; it grants nothing. */
export function MyPlayer({
  orgId,
  playerId,
  players,
}: {
  orgId: string;
  playerId: string;
  players: { id: string; name: string; disabled?: boolean }[];
}) {
  const [value, setValue] = useState(playerId);
  const [note, setNote] = useState<{ error?: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-neutral-500">Also a player:</span>
      <PickerSheet
        value={value}
        disabled={pending}
        title="Which player are you?"
        placeholder="Not a player"
        ariaLabel="Also a player"
        onChange={(next) => {
          const before = value;
          setValue(next);
          start(async () => {
            const result = await setMyPlayer(orgId, next);
            if (result.error) setValue(before);
            setNote(result);
          });
        }}
        options={[{ id: "", name: "Not a player" }, ...players]}
        className="max-w-[12rem] px-2 py-1 text-sm"
      />
      <span role="status" className={`text-xs ${note?.error && !pending ? "text-red-600 dark:text-red-400" : "text-neutral-500"}`}>
        {pending ? "Saving…" : note ? (note.error ?? "Saved") : ""}
      </span>
    </span>
  );
}
