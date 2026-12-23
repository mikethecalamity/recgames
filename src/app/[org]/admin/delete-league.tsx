"use client";

import { deleteLeague } from "@/app/org-actions";
import { TrashButton } from "@/components/autosave";
import { useUndoLater } from "@/components/undo-later";

/** A league's trash can, like a season's: asks first, then really deletes once the Undo bar goes away. */
export function DeleteLeagueButton({ orgId, leagueId, name }: { orgId: string; leagueId: string; name: string }) {
  const { later } = useUndoLater();
  return (
    <TrashButton
      label={`Delete ${name}`}
      onClick={() => {
        if (!confirm(`Delete ${name}? Its settings, admins, seasons, teams and schedules are deleted. Players stay in the organization.`))
          return;
        later(leagueId, `Deleted ${name}`, () => deleteLeague(orgId, leagueId));
      }}
    />
  );
}
