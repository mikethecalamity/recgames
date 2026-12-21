"use client";

import { useState } from "react";
import { dayLabel } from "@/lib/games/link-page";
import { LinkRow } from "./link-row";

export interface LinkTeam {
  id: string;
  name: string;
  /** Null: no game that night */
  nights: string[];
  people: { playerId: string; name: string; captain: boolean; hasEmail: boolean }[];
}

/** Pick a night (the next one first), then copy, email or turn off each person's link for it. */
export function LinkNights({
  leagueId,
  seasonId,
  nights,
  teams,
  links,
}: {
  leagueId: string;
  seasonId: string;
  nights: string[];
  teams: LinkTeam[];
  links: { id: string; playerId: string; night: string }[];
}) {
  const [night, setNight] = useState(nights[0]);
  const playing = teams.filter((t) => t.nights.includes(night));
  return (
    <>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="radiogroup" aria-label="Night">
        {nights.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={n === night}
            onClick={() => setNight(n)}
            className={`shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${
              n === night
                ? "border-emerald-600 bg-emerald-600 text-white"
                : "border-neutral-300 text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
            }`}
          >
            {dayLabel(n)}
          </button>
        ))}
      </div>
      {playing.map((t) => (
        <details key={t.id}>
          <summary className="cursor-pointer py-1 font-medium">{t.name}</summary>
          <ul className="divide-y divide-neutral-200 pl-3 dark:divide-neutral-800">
            {t.people.map((p) => (
              <LinkRow
                // Another night is another link: start the row over
                key={`${night}-${p.playerId}`}
                leagueId={leagueId}
                seasonId={seasonId}
                night={night}
                {...p}
                linkId={links.find((l) => l.playerId === p.playerId && l.night === night)?.id ?? null}
              />
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}
