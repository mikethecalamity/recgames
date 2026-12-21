"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { inputClass, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { HideWhilePending, useUndoLater } from "@/components/undo-later";
import { Card, Input, Switch } from "@/components/ui";
import { addDivision, deleteSeason, removeDivision, renameDivision } from "../actions";

/**
 * The Divisions switch and, when on, the divisions. Nothing is stored for "on": a season with divisions is on (so an
 * import that makes some turns it on), and can't be turned off until they're removed.
 */
export function DivisionsCard(props: { leagueId: string; seasonId: string; divisions: { id: string; name: string }[] }) {
  const has = props.divisions.length > 0;
  const [on, setOn] = useState(has);
  return (
    <Card>
      <Switch
        label="Divisions"
        hint={has ? "Remove the divisions first to turn this off." : "Split teams into groups, like Coed A and Coed B."}
        checked={has || on}
        disabled={has}
        onChange={(e) => setOn(e.target.checked)}
      />
      {(has || on) && <Divisions {...props} />}
    </Card>
  );
}

/** Divisions: rename by typing (saves when you leave the box), remove with an Undo bar. */
function Divisions({ leagueId, seasonId, divisions }: { leagueId: string; seasonId: string; divisions: { id: string; name: string }[] }) {
  const router = useRouter();
  const { later } = useUndoLater();
  const [status, setStatus] = useState<Record<string, RowStatus>>({});

  async function rename(id: string, name: string, was: string) {
    if (name.trim() === was) return;
    setStatus((s) => ({ ...s, [id]: { state: "saving" } }));
    try {
      const r = await renameDivision(leagueId, id, name);
      setStatus((s) => ({ ...s, [id]: r?.error ? { state: "error", error: r.error } : { state: "saved" } }));
      if (!r?.error) router.refresh();
    } catch {
      setStatus((s) => ({ ...s, [id]: { state: "error", error: "Couldn't save. Check your connection." } }));
    }
  }

  return (
    <div className="space-y-3">
      {divisions.length === 0 && <p className="text-sm text-neutral-500">No divisions. Teams all play together.</p>}
      {divisions.map((d) => (
        <HideWhilePending key={d.id} id={d.id}>
          <div className="flex items-center gap-2">
            <input
              defaultValue={d.name}
              aria-label="Division name"
              className={`${inputClass} min-w-0 flex-1`}
              onBlur={(e) => rename(d.id, e.target.value, d.name)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <StatusText status={status[d.id] ?? { state: "idle" }} />
            <TrashButton
              label={`Remove ${d.name}`}
              onClick={() =>
                later(d.id, `Removed ${d.name}`, async () => {
                  const r = await removeDivision(leagueId, d.id);
                  router.refresh();
                  return r;
                })
              }
            />
          </div>
        </HideWhilePending>
      ))}
      <ActionForm action={addDivision.bind(null, leagueId, seasonId)} resetOnSuccess className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Input name="name" required placeholder="Division name, like Coed A" aria-label="New division name" autoComplete="off" />
        </div>
        <SubmitButton variant="secondary">Add</SubmitButton>
      </ActionForm>
    </div>
  );
}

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
        if (!confirm(`Delete ${name}? Its divisions, teams, rosters and schedule are deleted. Players stay in the organization.`)) return;
        later(seasonId, `Deleted ${name}`, () => deleteSeason(leagueId, seasonId));
        if (backTo) router.push(backTo);
      }}
    />
  );
}
