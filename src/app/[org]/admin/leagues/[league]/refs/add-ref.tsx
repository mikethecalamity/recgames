"use client";

import { useState, useTransition } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { PickerSheet } from "@/components/picker-sheet";
import { Field, Input } from "@/components/ui";
import type { Candidate } from "@/lib/player-match";
import type { FormState } from "@/lib/types";
import { addRef } from "./actions";

/** Pick one of the organization's players (when `players` is given), or add someone new, as a roster does. */
export function AddRef({
  leagueId,
  eventId,
  players,
}: {
  leagueId: string;
  eventId: string | null;
  players?: { id: string; name: string }[];
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [same, setSame] = useState<{ name: string; candidates: Candidate[] } | null>(null);

  const addExisting = (playerId: string, done: () => void) =>
    start(async () => {
      setError(null);
      const fd = new FormData();
      fd.set("player_id", playerId);
      try {
        const r = await addRef(leagueId, eventId, undefined, fd);
        if (r && "error" in r && r.error) setError(r.error);
        else done();
      } catch {
        setError("Couldn't reach the server. Check your connection, then try again.");
      }
    });

  /** A name that could be someone already here comes back as a question instead of a new player. */
  async function addNew(_: FormState, fd: FormData): Promise<FormState> {
    setError(null);
    const r = await addRef(leagueId, eventId, undefined, fd);
    if (r && "candidates" in r) {
      setSame(r);
      return undefined;
    }
    setSame(null);
    return r;
  }

  return (
    <div className="space-y-3">
      {players && (
        <PickerSheet
          value=""
          options={players}
          onChange={(id) => addExisting(id, () => {})}
          placeholder={pending ? "Adding…" : "Pick from your players"}
          title="Add a ref"
          ariaLabel="Pick a ref from your players"
          disabled={pending}
          className="w-full"
        />
      )}
      {!adding ? (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
        >
          Add someone new
        </button>
      ) : (
        <ActionForm action={addNew} resetOnSuccess className="space-y-3 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First name">
              <Input name="first_name" required autoComplete="off" placeholder="Maya" />
            </Field>
            <Field label="Last name">
              <Input name="last_name" autoComplete="off" placeholder="Okafor" />
            </Field>
            <Field label="Phone">
              <Input name="phone" type="tel" required autoComplete="off" placeholder="555 010 0123" />
            </Field>
            <Field label="Email (optional)">
              <Input name="email" type="email" autoComplete="off" placeholder="maya@example.com" />
            </Field>
          </div>
          <div className="flex justify-end">
            <SubmitButton>Add ref</SubmitButton>
          </div>
          {/* After "Add ref", so Enter never answers the question by itself */}
          {same && (
            <div className="space-y-2 rounded-lg border border-amber-500 p-3" role="status">
              <p className="text-sm font-medium">Same person?</p>
              <p className="text-xs text-neutral-500">Picking someone already here keeps their saved contact info.</p>
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {same.candidates.map((c) => (
                  <li key={c.player_id} className="flex items-center justify-between gap-3 py-2">
                    <span className="min-w-0 truncate text-sm">
                      {c.name} <span className="text-neutral-500">({c.reason})</span>
                    </span>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        addExisting(c.player_id, () => {
                          setSame(null);
                          setAdding(false);
                        })
                      }
                      className="shrink-0 rounded-lg px-3 py-1 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
                    >
                      {pending ? "Adding…" : "Add"}
                    </button>
                  </li>
                ))}
              </ul>
              <SubmitButton variant="secondary" name="new_person" value={same.name}>
                New player
              </SubmitButton>
            </div>
          )}
        </ActionForm>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
