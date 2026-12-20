"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { inputClass, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { HideWhilePending, useUndoLater } from "@/components/undo-later";
import { Input } from "@/components/ui";
import { addDivision, deleteSeason, removeDivision, renameDivision } from "../actions";

/** Divisions: rename by typing (saves when you leave the box), remove with an Undo bar. */
export function Divisions({
  leagueId,
  seasonId,
  divisions,
}: {
  leagueId: string;
  seasonId: string;
  divisions: { id: string; name: string }[];
}) {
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

/** Delete a season: type its name to confirm, like deleting an account. */
export function DeleteSeason({ leagueId, seasonId, name }: { leagueId: string; seasonId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 sm:w-auto"
      >
        Delete season
      </button>
    );
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!matches) return;
        start(async () => {
          setError(null);
          const r = await deleteSeason(leagueId, seasonId);
          if (r?.error) setError(r.error);
        });
      }}
    >
      <p className="text-sm">
        This deletes the season with its divisions, teams, rosters, schedule and scores. Players stay in the league.
      </p>
      <p className="text-sm font-medium">Type the season name to delete it.</p>
      <Input
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={name}
        aria-label="Type the season name"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!matches || pending}
          className="rounded-lg bg-red-600 px-6 py-2.5 text-base font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {pending ? "Deleting…" : "Delete"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError(null);
          }}
          className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
