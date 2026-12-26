"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { AddButton, focusLeft, StatusText, TrashButton, inputClass, type RowStatus } from "@/components/autosave";
import { HideWhilePending, useUndoLater } from "@/components/undo-later";
import { Card } from "@/components/ui";
import { uid } from "@/lib/uid";
import { offeredVenues, type OrgVenue } from "../../../../../venues/load";
import { chipClass } from "../../../settings/league-venues";
import { saveSeasonSlots, setSeasonVenues } from "../settings/actions";
import { clock } from "@/lib/games/dates";

type SlotValue = { starts_at: string; label: string };
/** `was`: its saved time; none for a new one */
type Slot = SlotValue & { key: string; was?: string };
export interface DayPlan {
  weekday: number;
  /** Empty = same as the season */
  venues: string[];
  courts: string[];
  slots: SlotValue[];
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const link = "font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400";
/** A season's venues, courts and time slots, then any game day that differs from them. */
export function SeasonVenues({
  seasonId,
  venues,
  picked,
  pickedCourts,
  fromLeague,
  leagueVenues,
  slots,
  days,
  venuesHref,
}: {
  seasonId: string;
  venues: OrgVenue[];
  picked: string[];
  pickedCourts: string[];
  fromLeague: boolean;
  leagueVenues: string[];
  slots: SlotValue[];
  days: DayPlan[];
  venuesHref: string;
}) {
  return (
    <>
      <Card title="Venues">
        {venues.length === 0 ? (
          <p className="text-sm text-neutral-500">
            No venues yet.{" "}
            <Link href={venuesHref} className={link}>
              Add venues
            </Link>
          </p>
        ) : (
          <PlacePicker
            seasonId={seasonId}
            weekday={null}
            venues={venues}
            picked={picked}
            pickedCourts={pickedCourts}
            fromLeague={fromLeague}
            leagueVenues={leagueVenues}
          />
        )}
      </Card>
      <Card title="Time slots">
        <p className="-mt-2 text-sm text-neutral-500">When games start each night, like 6:30 and 7:30 PM.</p>
        <SlotEditor seasonId={seasonId} weekday={null} initial={slots} />
      </Card>
      {days.length > 0 && (
        <Card title="By game day">
          <p className="-mt-2 text-sm text-neutral-500">Each day uses the times and venues above unless you change it here.</p>
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {days.map((d) => (
              <Day key={d.weekday} seasonId={seasonId} day={d} venues={venues} season={{ venues: picked, courts: pickedCourts, slots }} />
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

function Day({
  seasonId,
  day,
  venues,
  season,
}: {
  seasonId: string;
  day: DayPlan;
  venues: OrgVenue[];
  season: { venues: string[]; courts: string[]; slots: SlotValue[] };
}) {
  const name = DAYS[day.weekday];
  const places = venues
    .filter((v) => season.venues.includes(v.id))
    .map((v) =>
      [
        v.nickname || v.name,
        v.courts
          .filter((c) => season.courts.includes(c.id))
          .map((c) => c.name)
          .join(", "),
      ]
        .filter(Boolean)
        .join(" "),
    );
  return (
    <section aria-label={name} className="space-y-3 py-4 first:pt-0 last:pb-0">
      <h3 className="font-semibold">{name}</h3>
      <SameOrOwn
        what="Times"
        own={day.slots.length > 0}
        summary={season.slots.map((s) => clock(s.starts_at)).join(", ") || "none yet"}
        reset={() => saveSeasonSlots(seasonId, [], day.weekday)}
      >
        <SlotEditor seasonId={seasonId} weekday={day.weekday} initial={day.slots.length ? day.slots : season.slots} />
      </SameOrOwn>
      <SameOrOwn
        what="Venues"
        own={day.venues.length > 0}
        summary={places.join(" · ") || "none yet"}
        reset={() => setSeasonVenues(seasonId, { venueIds: [], courtIds: [] }, day.weekday)}
      >
        <PlacePicker
          seasonId={seasonId}
          weekday={day.weekday}
          venues={venues}
          picked={day.venues.length ? day.venues : season.venues}
          pickedCourts={day.venues.length ? day.courts : season.courts}
          fromLeague={false}
        />
      </SameOrOwn>
    </section>
  );
}

/** "Same as the season" with a Change link, or the day's own editor with a way back. Nothing is saved until something changes. */
function SameOrOwn({
  what,
  own,
  summary,
  reset,
  children,
}: {
  what: string;
  own: boolean;
  summary: string;
  reset: () => Promise<{ error?: string }>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(own);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  async function back() {
    setStatus({ state: "saving" });
    try {
      const r = await reset();
      setStatus(r.error ? { state: "error", error: r.error } : { state: "idle" });
      if (!r.error) setOpen(false);
    } catch {
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-medium">{what}</span>
        {open ? (
          <button type="button" className={link} disabled={status.state === "saving"} onClick={() => void back()}>
            Same as the season
          </button>
        ) : (
          <>
            <span className="min-w-0 text-neutral-500">Same as the season ({summary})</span>
            <button type="button" className={link} onClick={() => setOpen(true)}>
              Change
            </button>
          </>
        )}
        <StatusText status={status} />
      </div>
      {open && children}
    </div>
  );
}

/** Venues and their courts, for the season (weekday null) or one day. Taps save at once. */
function PlacePicker({
  seasonId,
  weekday,
  venues,
  picked,
  pickedCourts,
  fromLeague,
  leagueVenues = [],
}: {
  seasonId: string;
  weekday: number | null;
  venues: OrgVenue[];
  picked: string[];
  pickedCourts: string[];
  fromLeague: boolean;
  /** The league's, for the way back to them (a season's are its own copy) */
  leagueVenues?: string[];
}) {
  const [on, setOn] = useState(picked);
  const [courts, setCourts] = useState(pickedCourts);
  const [fresh, setFresh] = useState(fromLeague);
  const [vStatus, setVStatus] = useState<RowStatus>({ state: "idle" });

  async function saveVenues(nextOn: string[], nextCourts: string[]) {
    // An empty day means "same as the season", so it's a choice of its own, not the last chip turned off
    if (weekday !== null && !nextOn.length) {
      return setVStatus({ state: "error", error: "Pick another venue first, or use Same as the season." });
    }
    const [prevOn, prevCourts] = [on, courts];
    setOn(nextOn);
    setCourts(nextCourts);
    setFresh(false);
    setVStatus({ state: "saving" });
    try {
      const r = await setSeasonVenues(seasonId, { venueIds: nextOn, courtIds: nextCourts }, weekday);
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

  const league = venues.filter((v) => leagueVenues.includes(v.id));
  const leagueIds = league.map((v) => v.id);
  const leagueCourts = league.flatMap((v) => v.courts.map((c) => c.id));
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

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

  return (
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
      {offeredVenues(venues, [...picked, ...on]).map((v) => (
        <div key={v.id} className="space-y-2">
          <button type="button" aria-pressed={on.includes(v.id)} onClick={() => toggleVenue(v)} className={chipClass(on.includes(v.id))}>
            {v.name}
            {v.hidden && " (hidden)"}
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
              <p className="pl-3 text-xs text-neutral-500">Nothing more to pick</p>
            ))}
        </div>
      ))}
      {league.length > 0 && !(same(on, leagueIds) && same(courts, leagueCourts)) && (
        <button
          type="button"
          onClick={() => void saveVenues(leagueIds, leagueCourts)}
          className="block text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
        >
          Same as the league
        </button>
      )}
      <StatusText status={vStatus} />
    </div>
  );
}

/** Start times, for the season (weekday null) or one day. A row saves when you leave it, if it changed. */
function SlotEditor({ seasonId, weekday, initial }: { seasonId: string; weekday: number | null; initial: SlotValue[] }) {
  const { later } = useUndoLater();
  const [slots, setSlots] = useState<Slot[]>(initial.map((s) => ({ ...s, key: uid(), was: s.starts_at })));
  const [sStatus, setSStatus] = useState<RowStatus>({ state: "idle" });
  const slotsRef = useRef(slots);
  const values = (xs: Slot[]) => xs.map((s) => ({ starts_at: s.starts_at, label: s.label }));
  const savedRef = useRef(JSON.stringify(values(slots)));

  const commitSlots = (next: Slot[]) => {
    slotsRef.current = next;
    setSlots(next);
  };
  async function saveSlots(next: Slot[]) {
    if (weekday !== null && !next.length) {
      const error = "Keep at least one time, or use Same as the season.";
      setSStatus({ state: "error", error });
      return { error };
    }
    if (next.some((s) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.starts_at))) {
      setSStatus({ state: "error", error: "Pick a time for every slot." });
      return { error: "Pick a time for every slot." };
    }
    setSStatus({ state: "saving" });
    try {
      const sent = next.map((s) => ({ starts_at: s.starts_at, label: s.label, was: s.was }));
      let r = await saveSeasonSlots(seasonId, sent, weekday);
      if (r.ask) {
        if (!confirm(r.ask)) {
          commitSlots(next.map((s) => ({ ...s, starts_at: s.was ?? s.starts_at })));
          setSStatus({ state: "idle" });
          return { error: "Not changed." };
        }
        r = await saveSeasonSlots(seasonId, sent, weekday, true);
      }
      setSStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
      if (!r.error) {
        savedRef.current = JSON.stringify(values(next));
        commitSlots(next.map((s) => ({ ...s, was: s.starts_at })));
      }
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
    <div className="space-y-3">
      {slots.map((s) => (
        <HideWhilePending key={s.key} id={s.key}>
          <div
            className="flex items-center gap-2"
            onBlur={(e) =>
              focusLeft(e) && JSON.stringify(values(slotsRef.current)) !== savedRef.current && void saveSlots(slotsRef.current)
            }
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
              onClick={() => {
                const remove = () => saveSlots(slotsRef.current.filter((x) => x.key !== s.key));
                // A single day removes at once: a delete still waiting on Undo would outlive "Same as the season" and undo it
                if (weekday === null) later(s.key, `Removed ${s.starts_at}`, remove);
                else void remove();
              }}
            />
          </div>
        </HideWhilePending>
      ))}
      <div className="flex items-center justify-between gap-2">
        <AddButton onClick={add}>Add time slot</AddButton>
        <StatusText status={sStatus} />
      </div>
    </div>
  );
}
