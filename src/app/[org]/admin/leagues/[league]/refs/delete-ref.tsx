"use client";

import { TrashButton } from "@/components/autosave";
import { useUndoLater } from "@/components/undo-later";
import { removeRef } from "./actions";

/** A ref's trash can: asks first, then really removes them once the Undo bar goes away. */
export function DeleteRefButton({ leagueId, officialId, name }: { leagueId: string; officialId: string; name: string }) {
  const { later } = useUndoLater();
  return (
    <TrashButton
      label={`Remove ${name} from the refs`}
      onClick={() => {
        if (
          !confirm(
            `Remove ${name} from this league's refs? Their upcoming games lose them and their score links stop working. Games already played keep them, and they stay in your players.`,
          )
        )
          return;
        later(officialId, `Removed ${name}`, () => removeRef(leagueId, officialId));
      }}
    />
  );
}
