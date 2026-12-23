"use client";

import { useState, useTransition } from "react";
import { Switch } from "@/components/ui";
import { setExhibition } from "./actions";

/** Marks a regular-season game as one that doesn't count. Saves at once; a failed save puts it back. */
export function ExhibitionSwitch({ leagueId, matchId, on: saved }: { leagueId: string; matchId: string; on: boolean }) {
  const [on, setOn] = useState(saved);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <div>
      <Switch
        label="Exhibition"
        hint="Doesn't count in the standings"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setOn(next);
          setError("");
          start(async () => {
            const r = await setExhibition(leagueId, matchId, next).catch(() => ({ error: "Couldn't save. Check your connection." }));
            if (!r.error) return;
            setOn(!next);
            setError(r.error);
          });
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
