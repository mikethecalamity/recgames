"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AddButton, StatusText, TrashButton, inputClass, type RowStatus } from "@/components/autosave";
import { HideWhilePending, useUndoLater } from "@/components/undo-later";
import { Card } from "@/components/ui";
import { uid } from "@/lib/uid";
import type { OrgVenue } from "../../../../../venues/load";
import { chipClass } from "../../../settings/league-venues";
import { saveSeasonSlots, setSeasonVenues } from "../settings/actions";

type Slot = { key: string; starts_at: string; label: string };

/** A season's venues, courts and time slots. Taps save at once; slot times save when you leave the row. */
export function SeasonVenues({
  seasonId,
  venues,
  picked,
  pickedCourts,
  fromLeague,
  slots: initial,
  venuesHref,
}: {
  seasonId: string;
  venues: OrgVenue[];
  picked: string[];
  pickedCourts: string[];
  fromLeague: boolean;
  slots: { starts_at: string; label: string }[];
  venuesHref: string;
}) {
  const { later } = useUndoLater();
  const [on, setOn] = useState(picked);
  const [courts, setCourts] = useState(pickedCourts);
  const [fresh, setFresh] = useState(fromLeague);
  const [vStatus, setVStatus] = useState<RowStatus>({ state: "idle" });
  const [slots, setSlots] = useState<Slot[]>(initial.map((s) => ({ ...s, key: uid() })));
  const [sStatus, setSStatus] = useState<RowStatus>({ state: "idle" });
  const slotsRef = useRef(slots);

  async function saveVenues(nextOn: string[], nextCourts: string[]) {
    const [prevOn, prevCourts] = [on, courts];
    setOn(nextOn);
    setCourts(nextCourts);
    setFresh(false);
    setVStatus({ state: "saving" });
    try {
      const r = await setSeasonVenues(seasonId, { venueIds: nextOn, courtIds: nextCourts });
      if (r.error) {
        setOn(prevOn);
        setCourts(prevCourts);
      }
      setVStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
    } catch {
      setOn(prevOn);
      setCourts(prevCourts);
      setVStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }

  function toggleVenue(v: OrgVenue) {
    const ids = v.courts.map((c) => c.id);
    if (on.includes(v.id))
      void saveVenues(
        on.filter((x) => x !== v.id),
        courts.filter((c) => !ids.includes(c)),
      );
    else
      void saveVenues(
        venues.map((x) => x.id).filter((x) => x === v.id || on.includes(x)),
        [...courts, ...ids],
      );
  }
  const toggleCourt = (id: string) => void saveVenues(on, courts.includes(id) ? courts.filter((c) => c !== id) : [...courts, id]);

  const commitSlots = (next: Slot[]) => {
    slotsRef.current = next;
    setSlots(next);
  };
  async function saveSlots(next: Slot[]) {
    if (next.some((s) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.starts_at))) {
      setSStatus({ state: "error", error: "Pick a time for every slot." });
      return { error: "Pick a time for every slot." };
    }
    setSStatus({ state: "saving" });
    try {
      const r = await saveSeasonSlots(
        seasonId,
        next.map((s) => ({ starts_at: s.starts_at, label: s.label })),
      );
      setSStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
      if (!r.error) commitSlots(next);
      return r;
    } catch {
      const error = "Couldn't save. Check your connection.";
      setSStatus({ state: "error", error });
      return { error };
    }
  }
  const change = (key: string, patch: Partial<Slot>) => commitSlots(slots.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const add = () => {
    const last = slotsRef.current.at(-1)?.starts_at;
    const next = last ? `${String(Math.min(23, Number(last.slice(0, 2)) + 1)).padStart(2, "0")}${last.slice(2)}` : "19:00";
    void saveSlots([...slotsRef.current, { key: uid(), starts_at: next, label: "" }]);
  };

  return (
    <>
      <Card title="Venues and courts">
        {venues.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No venues yet.{" "}
            <Link href={venuesHref} className="text-emerald-700 hover:underline dark:text-emerald-400">
              Add venues
            </Link>
          </p>
        ) : (
          <div className="space-y-4">
            {fresh && (
              <p className="text-sm text-neutral-500">
                These are the league&apos;s venues. Tap one to keep them for this season.{" "}
                <button
                  type="button"
                  onClick={() => void saveVenues(on, courts)}
                  className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  Use these
                </button>
              </p>
            )}
            {venues.map((v) => (
              <div key={v.id} className="space-y-2">
                <button
                  type="button"
                  aria-pressed={on.includes(v.id)}
                  onClick={() => toggleVenue(v)}
                  className={chipClass(on.includes(v.id))}
                >
                  {v.name}
                </button>
                {v.address && <p className="text-xs text-neutral-500">{v.address}</p>}
                {on.includes(v.id) &&
                  (v.courts.length ? (
                    <div className="flex flex-wrap gap-2 pl-3">
                      {v.courts.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          aria-pressed={courts.includes(c.id)}
                          onClick={() => toggleCourt(c.id)}
                          className={`${chipClass(courts.includes(c.id))} !py-1`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="pl-3 text-xs text-neutral-500">No courts</p>
                  ))}
              </div>
            ))}
            <StatusText status={vStatus} />
          </div>
        )}
      </Card>

      <Card title="Time slots">
        <p className="-mt-2 text-sm text-neutral-500">When games start each night, like 18:30 and 19:30. A park can have just one.</p>
        {slots.map((s) => (
          <HideWhilePending key={s.key} id={s.key}>
            <div
              className="flex items-center gap-2"
              onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && void saveSlots(slotsRef.current)}
            >
              <input
                type="time"
                value={s.starts_at}
                onChange={(e) => change(s.key, { starts_at: e.target.value })}
                aria-label="Start time"
                className={inputClass}
              />
              <input
                value={s.label}
                onChange={(e) => change(s.key, { label: e.target.value })}
                placeholder="Label (optional)"
                aria-label="Label"
                autoComplete="off"
                className={`${inputClass} min-w-0 flex-1`}
              />
              <TrashButton
                label={`Remove ${s.starts_at}`}
                onClick={() =>
                  later(s.key, `Removed ${s.starts_at}`, async () => {
                    const rest = slotsRef.current.filter((x) => x.key !== s.key);
                    const r = await saveSlots(rest);
                    return r;
                  })
                }
              />
            </div>
          </HideWhilePending>
        ))}
        <div className="flex items-center justify-between gap-2">
          <AddButton onClick={add}>Add time slot</AddButton>
          <StatusText status={sStatus} />
        </div>
      </Card>
    </>
  );
}
