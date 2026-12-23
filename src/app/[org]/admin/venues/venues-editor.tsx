"use client";

import { arrayMove } from "@dnd-kit/sortable";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AddressInput } from "@/components/address-input";
import { AddButton, focusLeft, inputClass, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { SortableItem, SortableList, useReordered } from "@/components/sortable";
import { HideWhilePending, useUndoLater } from "@/components/undo-later";
import { uid } from "@/lib/uid";
import { deleteVenue, reorderVenues, saveVenue } from "./actions";
import { VenueEye } from "../privacy-buttons";
import type { OrgVenue } from "./load";

const small =
  "rounded-lg px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800 disabled:hover:bg-transparent";

/** The organization's venues: each card saves when you leave it; delete has an Undo bar. */
export function VenuesEditor({ orgId, initial }: { orgId: string; initial: OrgVenue[] }) {
  const router = useRouter();
  const { later } = useUndoLater();
  const [drafts, setDrafts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [venues, show] = useReordered(initial);
  const ids = venues.map((v) => v.id);

  async function reorder(order: string[]) {
    show(order);
    setError(null);
    let failed: string | undefined;
    try {
      failed = (await reorderVenues(orgId, order)).error;
    } catch {
      failed = "Couldn't save the order. Check your connection.";
    }
    if (failed) {
      show(null);
      setError(failed);
    } else router.refresh();
  }

  return (
    <div className="space-y-4">
      {initial.length === 0 && drafts.length === 0 && <p className="text-sm text-neutral-500">No venues yet.</p>}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <SortableList ids={ids} onReorder={reorder}>
        <ul className="space-y-4 empty:hidden">
          {venues.map((v, i) => (
            <HideWhilePending key={v.id} id={v.id}>
              <SortableItem id={v.id} label={v.name} byGrip>
                {(grip) => (
                  <VenueCard
                    key={`${v.id}:${v.courts.map((c) => c.id).join(",")}`}
                    orgId={orgId}
                    venue={v}
                    onSaved={() => router.refresh()}
                    onDelete={() =>
                      later(v.id, `Deleted ${v.name}`, async () => {
                        const r = await deleteVenue(orgId, v.id);
                        router.refresh();
                        return r;
                      })
                    }
                    grip={venues.length > 1 && grip}
                    onUp={i > 0 ? () => reorder(arrayMove(ids, i, i - 1)) : undefined}
                    onDown={i < venues.length - 1 ? () => reorder(arrayMove(ids, i, i + 1)) : undefined}
                  />
                )}
              </SortableItem>
            </HideWhilePending>
          ))}
        </ul>
      </SortableList>
      {drafts.map((k) => (
        <VenueCard
          key={k}
          orgId={orgId}
          onSaved={() => {
            setDrafts((d) => d.filter((x) => x !== k));
            router.refresh();
          }}
          onDelete={() => setDrafts((d) => d.filter((x) => x !== k))}
        />
      ))}
      <AddButton onClick={() => setDrafts((d) => [...d, uid()])}>Add venue</AddButton>
    </div>
  );
}

type Court = { key: string; id?: string; name: string };

function VenueCard({
  orgId,
  venue,
  onSaved,
  onDelete,
  grip,
  onUp,
  onDown,
}: {
  orgId: string;
  venue?: OrgVenue;
  onSaved: () => void;
  onDelete: () => void;
  grip?: React.ReactNode;
  onUp?: () => void;
  onDown?: () => void;
}) {
  const [name, setName] = useState(venue?.name ?? "");
  const [nickname, setNickname] = useState(venue?.nickname ?? "");
  const [address, setAddress] = useState(venue?.address ?? "");
  const [notes, setNotes] = useState(venue?.notes ?? "");
  const [courts, setCourts] = useState<Court[]>((venue?.courts ?? []).map((c) => ({ key: c.id, id: c.id, name: c.name })));
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  const [id, setId] = useState(venue?.id);
  const [focus, setFocus] = useState<string | null>(null);

  async function save(next: { name: string; nickname: string; address: string; notes: string; courts: Court[] }) {
    if (!next.name.trim()) {
      if (id || next.courts.length) setStatus({ state: "error", error: "Name the venue." });
      return;
    }
    if (next.courts.some((c) => !c.name.trim())) {
      setStatus({ state: "error", error: "Name every place to play or remove it." });
      return;
    }
    setStatus({ state: "saving" });
    try {
      const r = await saveVenue(orgId, {
        id,
        name: next.name,
        nickname: next.nickname,
        address: next.address,
        notes: next.notes,
        courts: next.courts.map((c) => ({ id: c.id, name: c.name })),
      });
      if (r.error) {
        setStatus({ state: "error", error: r.error });
        return;
      }
      setId(r.id);
      setDirty(false);
      setStatus({ state: "saved" });
      onSaved();
    } catch {
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }

  const edit = (patch: Partial<{ name: string; nickname: string; address: string; notes: string }>) => {
    if (patch.name !== undefined) setName(patch.name);
    if (patch.nickname !== undefined) setNickname(patch.nickname);
    if (patch.address !== undefined) setAddress(patch.address);
    if (patch.notes !== undefined) setNotes(patch.notes);
    setDirty(true);
  };
  const removeCourt = (key: string) => {
    const next = courts.filter((c) => c.key !== key);
    setCourts(next);
    if (id) void save({ name, nickname, address, notes, courts: next });
    else setDirty(true);
  };

  return (
    <section
      // A new venue saves only when you tap Add (like RecDraft); a saved one saves when you leave it
      onBlur={(e) => id && focusLeft(e) && dirty && void save({ name, nickname, address, notes, courts })}
      className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800"
    >
      <div className="flex items-center gap-1">
        {grip}
        <input
          value={name}
          onChange={(e) => edit({ name: e.target.value })}
          placeholder="Venue name, like Riverside Park"
          aria-label="Venue name"
          autoComplete="off"
          autoFocus={!venue}
          className={`${inputClass} min-w-0 flex-1 font-semibold`}
        />
        {onUp && (
          <button type="button" className={small} onClick={onUp} aria-label={`Move ${name} up`}>
            ↑
          </button>
        )}
        {onDown && (
          <button type="button" className={small} onClick={onDown} aria-label={`Move ${name} down`}>
            ↓
          </button>
        )}
        {venue && <VenueEye orgId={orgId} venueId={venue.id} hidden={venue.hidden} />}
        <TrashButton label={`Delete ${name || "venue"}`} onClick={onDelete} />
      </div>
      {venue?.hidden && (
        <p className="text-xs text-neutral-500">
          Hidden: new leagues and seasons can&apos;t pick it. It stays where it&apos;s used, and imports still know it.
        </p>
      )}
      <input
        value={nickname}
        onChange={(e) => edit({ nickname: e.target.value })}
        placeholder="Nickname for schedules, like RP (optional)"
        aria-label="Nickname"
        maxLength={20}
        autoComplete="off"
        className={`${inputClass} w-full`}
      />
      <AddressInput
        value={address}
        onChange={(v) => edit({ address: v })}
        // Picking a place fills the address, and the name too while it's blank
        onPick={(p) => edit(name.trim() ? { address: p.address } : { address: p.address, name: p.name })}
        placeholder="Address or place, like Riverside Park (optional)"
        className={`${inputClass} w-full`}
      />
      <input
        value={notes}
        onChange={(e) => edit({ notes: e.target.value })}
        placeholder="Notes, like parking or gate code (optional)"
        aria-label="Notes"
        autoComplete="off"
        className={`${inputClass} w-full`}
      />
      <div className="space-y-2">
        <p className="text-sm font-medium">Places to play</p>
        {courts.length === 0 && <p className="text-xs text-neutral-500">None listed. Fine when there&apos;s only one.</p>}
        {courts.map((c) => (
          <div key={c.key} className="flex items-center gap-2">
            <input
              value={c.name}
              onChange={(e) => {
                setCourts(courts.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)));
                setDirty(true);
              }}
              placeholder="Like Court 1, Field 2 or Rink A"
              aria-label="Place to play"
              autoComplete="off"
              autoFocus={focus === c.key}
              className={`${inputClass} min-w-0 flex-1`}
            />
            <TrashButton label={`Remove ${c.name || "place to play"}`} onClick={() => removeCourt(c.key)} />
          </div>
        ))}
        <div className="flex items-center justify-between gap-2">
          <AddButton
            onClick={() => {
              const key = `new-${uid()}`;
              setCourts([...courts, { key, name: "" }]);
              setFocus(key);
            }}
          >
            Add place to play
          </AddButton>
          <StatusText status={status} />
        </div>
      </div>
      {!id && (
        <div className="flex justify-end gap-2">
          <button type="button" className={small} onClick={onDelete}>
            Cancel
          </button>
          <button
            type="button"
            disabled={status.state === "saving"}
            onClick={() => void save({ name, nickname, address, notes, courts })}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Add venue
          </button>
        </div>
      )}
    </section>
  );
}
