"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { TrashButton } from "@/components/autosave";
import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input } from "@/components/ui";
import { HideWhilePending, useUndoLater } from "@/components/undo-later";
import type { Candidate } from "@/lib/player-match";
import type { FormState } from "@/lib/types";
import { addToRoster, deleteTeam, removeFromRoster, setCaptain } from "../../../actions";

export interface RosterPlayer {
  id: string;
  name: string;
  captain: boolean;
  /** "Needs a phone number"… when they're missing contact info the organization asks for */
  needs: string | null;
  href: string;
}

export function Roster({ leagueId, teamId, players }: { leagueId: string; teamId: string; players: RosterPlayer[] }) {
  const router = useRouter();
  const { later } = useUndoLater();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (players.length === 0) return <p className="text-sm text-neutral-500">No players yet.</p>;
  return (
    <div className="space-y-2">
      <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {players.map((p) => (
          <HideWhilePending key={p.id} id={p.id}>
            <li className="flex items-center gap-2 py-2">
              <button
                type="button"
                disabled={pending}
                aria-pressed={p.captain}
                aria-label={p.captain ? `Remove ${p.name} as captain` : `Make ${p.name} captain`}
                title={p.captain ? "Captain" : "Make captain"}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    const r = await setCaptain(leagueId, teamId, p.id, !p.captain);
                    if (r?.error) setError(r.error);
                    router.refresh();
                  })
                }
                className={`rounded-lg p-2 disabled:opacity-50 ${p.captain ? "text-amber-500" : "text-neutral-400 hover:text-amber-500"}`}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"
                  />
                </svg>
              </button>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              {p.needs && (
                <Link href={p.href} className="shrink-0 text-xs text-amber-700 hover:underline dark:text-amber-400">
                  {p.needs}
                </Link>
              )}
              <TrashButton
                label={`Remove ${p.name}`}
                onClick={() =>
                  later(p.id, `Removed ${p.name}`, async () => {
                    const r = await removeFromRoster(leagueId, teamId, p.id);
                    router.refresh();
                    return r;
                  })
                }
              />
            </li>
          </HideWhilePending>
        ))}
      </ul>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

/** Deletes the team after the Undo bar runs out, back on the season page. Teams with games on the schedule stay. */
export function DeleteTeam({ leagueId, teamId, name, seasonHref }: { leagueId: string; teamId: string; name: string; seasonHref: string }) {
  const router = useRouter();
  const { later } = useUndoLater();
  return (
    <button
      type="button"
      onClick={() => {
        router.push(seasonHref);
        later(teamId, `Deleted ${name}`, async () => {
          const r = await deleteTeam(leagueId, teamId);
          router.refresh();
          return r;
        });
      }}
      className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
    >
      Delete team
    </button>
  );
}

/** Search the league's players and add one, or add someone new. */
export function AddPlayer({
  leagueId,
  teamId,
  available,
}: {
  leagueId: string;
  teamId: string;
  available: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [same, setSame] = useState<{ name: string; candidates: Candidate[] } | null>(null);
  const term = q.trim().toLowerCase();
  const found = term ? available.filter((p) => p.name.toLowerCase().includes(term)).slice(0, 8) : [];

  const addExisting = (playerId: string, done: () => void) =>
    start(async () => {
      setError(null);
      const fd = new FormData();
      fd.set("player_id", playerId);
      try {
        const r = await addToRoster(leagueId, teamId, undefined, fd);
        if (r && "error" in r && r.error) setError(r.error);
        else done();
        router.refresh();
      } catch {
        setError("Couldn't reach the server. Check your connection, then try again.");
      }
    });

  /** A name that could be someone already here comes back as a question instead of a new player. */
  async function addNew(_: FormState, fd: FormData): Promise<FormState> {
    setError(null);
    const r = await addToRoster(leagueId, teamId, undefined, fd);
    if (r && "candidates" in r) {
      setSame(r);
      return undefined;
    }
    setSame(null);
    return r;
  }

  return (
    <div className="space-y-3">
      <Input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search the league's players"
        aria-label="Search the league's players"
        autoComplete="off"
      />
      {term && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {found.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0 truncate">{p.name}</span>
              <button
                type="button"
                disabled={pending}
                onClick={() => addExisting(p.id, () => setQ(""))}
                className="rounded-lg px-3 py-1 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
              >
                {pending ? "Adding…" : "Add"}
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="px-3 py-2 text-sm text-neutral-500">No one with that name is free to add.</li>}
        </ul>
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
            <Field label="Email">
              <Input name="email" type="email" autoComplete="off" placeholder="maya@example.com" />
            </Field>
            <Field label="Phone">
              <Input name="phone" type="tel" autoComplete="off" placeholder="555 010 0123" />
            </Field>
          </div>
          <div className="flex justify-end">
            <SubmitButton>Add to team</SubmitButton>
          </div>
          {/* After "Add to team", so Enter never answers the question by itself */}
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
