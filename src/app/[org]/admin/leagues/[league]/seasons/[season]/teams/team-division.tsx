"use client";

import { useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { setTeamDivision } from "../../actions";

/** A team's division, saved when picked. */
export function TeamDivision({
  leagueId,
  team,
  division,
  divisions,
  archived,
}: {
  leagueId: string;
  team: { id: string; name: string };
  division: string | null;
  divisions: { id: string; name: string }[];
  archived: boolean;
}) {
  const [picked, setPicked] = useState(division ?? "");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  function pick(next: string) {
    setPicked(next);
    setNote("");
    start(async () => {
      try {
        let r = await setTeamDivision(leagueId, team.id, next || null);
        if (r.confirm) {
          if (!confirm(r.confirm)) return setPicked(division ?? "");
          r = await setTeamDivision(leagueId, team.id, next || null, true);
        }
        if (r.error) {
          setPicked(division ?? "");
          setNote(r.error);
        } else if (r.warning) alert(r.warning); // the row moves to its new group, so a note here would go with it
      } catch {
        setPicked(division ?? "");
        setNote("Couldn't save. Check your connection.");
      }
    });
  }
  return (
    <div className="w-32 shrink-0 sm:w-44">
      <select
        aria-label={`${team.name}'s division`}
        value={picked}
        disabled={pending || archived}
        onChange={(e) => pick(e.target.value)}
        className={`${inputClass} w-full truncate ${picked ? "" : "border-amber-500! text-amber-700 dark:text-amber-400"}`}
      >
        <option value="">No division</option>
        {divisions.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      {note && (
        <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
          {note}
        </p>
      )}
    </div>
  );
}
