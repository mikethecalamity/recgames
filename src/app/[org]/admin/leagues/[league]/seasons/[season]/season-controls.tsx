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
}: {
  leagueId: string;
  seasonId: string;
  name: string;
  /** From the season's own page: where to go once it's deleted */
  backTo?: string;
}) {
  const { later } = useUndoLater();
  const router = useRouter();
  return (
    <TrashButton
      label="Delete season"
      onClick={() => {
        if (!confirm(`Delete ${name}? Its teams, rosters and schedule are deleted. Players stay in the organization.`)) return;
        later(seasonId, `Deleted ${name}`, () => deleteSeason(leagueId, seasonId));
        if (backTo) router.push(backTo);
      }}
    />
  );
}
