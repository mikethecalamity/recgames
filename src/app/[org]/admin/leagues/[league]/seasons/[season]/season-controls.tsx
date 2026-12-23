"use client";

import { useRouter } from "next/navigation";
import { TrashButton } from "@/components/autosave";
import { useUndoLater } from "@/components/undo-later";
import { deleteSeason } from "../actions";

/** RecDraft's trash can: asks first, then hides the season with an Undo bar; it's really deleted once the bar goes away. */
export function DeleteSeasonButton({
  leagueId,
  seasonId,
  name,
  backTo,
  template,
}: {
  leagueId: string;
  seasonId: string;
  name: string;
  /** From the season's own page: where to go once it's deleted */
  backTo?: string;
  template?: boolean;
}) {
  const { later } = useUndoLater();
  const router = useRouter();
  return (
    <TrashButton
      label={template ? "Delete template" : "Delete season"}
      onClick={() => {
        const what = template
          ? "Seasons made from it stay as they are."
          : "Its teams, rosters and schedule are deleted. Players stay in the organization.";
        if (!confirm(`Delete ${name}? ${what}`)) return;
        later(seasonId, `Deleted ${name}`, () => deleteSeason(leagueId, seasonId));
        if (backTo) router.push(backTo);
      }}
    />
  );
}
