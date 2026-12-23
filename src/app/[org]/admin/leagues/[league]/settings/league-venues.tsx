"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusText, type RowStatus } from "@/components/autosave";
import { chipClass } from "@/components/chip-class";
import { Card } from "@/components/ui";
import { offeredVenues, type OrgVenue } from "../../../venues/load";

export { chipClass };

/** The league's default venues: tap to add or remove, saved at once. New seasons start from these. */
export function LeagueVenues({
  save,
  venues: all,
  picked,
  venuesHref,
  title = "Venues",
}: {
  save: (venueIds: string[]) => Promise<{ error?: string }>;
  venues: OrgVenue[];
  picked: string[];
  venuesHref: string;
  title?: string;
}) {
  const venues = offeredVenues(all, picked);
  const [on, setOn] = useState(picked);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });

  async function toggle(id: string) {
    const prev = on;
    // Keep the organization's order
    const next = venues.map((v) => v.id).filter((x) => (x === id ? !on.includes(x) : on.includes(x)));
    setOn(next);
    setStatus({ state: "saving" });
    try {
      const r = await save(next);
      if (r.error) setOn(prev);
      setStatus(r.error ? { state: "error", error: r.error } : { state: "saved" });
    } catch {
      setOn(prev);
      setStatus({ state: "error", error: "Couldn't save. Check your connection." });
    }
  }

  return (
    <Card title={title}>
      <p className="-mt-2 text-sm text-neutral-500">Where this league usually plays. Each season starts with these and can change them.</p>
      {venues.length === 0 ? (
        <p className="text-sm text-neutral-500">
          {all.length ? "Every venue is hidden." : "No venues yet."}{" "}
          <Link href={venuesHref} className="text-emerald-700 hover:underline dark:text-emerald-400">
            {all.length ? "See venues" : "Add venues"}
          </Link>
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {venues.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={on.includes(v.id)}
              onClick={() => toggle(v.id)}
              className={chipClass(on.includes(v.id))}
            >
              {v.name}
              {v.hidden && " (hidden)"}
            </button>
          ))}
          <StatusText status={status} />
        </div>
      )}
    </Card>
  );
}
