"use client";

import Link from "next/link";
import { useState } from "react";
import { StatusText, type RowStatus } from "@/components/autosave";
import { Card } from "@/components/ui";
import type { OrgVenue } from "../../../venues/load";
import { setLeagueVenues } from "../actions";

export const chipClass = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
    on
      ? "border-emerald-600 bg-emerald-600 text-white"
      : "border-neutral-300 text-neutral-600 hover:border-emerald-500 dark:border-neutral-700 dark:text-neutral-300"
  }`;

/** The league's default venues: tap to add or remove, saved at once. New seasons start from these. */
export function LeagueVenues({
  leagueId,
  venues,
  picked,
  venuesHref,
  title = "Venues",
}: {
  leagueId: string;
  venues: OrgVenue[];
  picked: string[];
  venuesHref: string;
  title?: string;
}) {
  const [on, setOn] = useState(picked);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });

  async function toggle(id: string) {
    const prev = on;
    // Keep the organization's order
    const next = venues.map((v) => v.id).filter((x) => (x === id ? !on.includes(x) : on.includes(x)));
    setOn(next);
    setStatus({ state: "saving" });
    try {
      const r = await setLeagueVenues(leagueId, next);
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
          No venues yet.{" "}
          <Link href={venuesHref} className="text-emerald-700 hover:underline dark:text-emerald-400">
            Add venues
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
            </button>
          ))}
          <StatusText status={status} />
        </div>
      )}
    </Card>
  );
}
