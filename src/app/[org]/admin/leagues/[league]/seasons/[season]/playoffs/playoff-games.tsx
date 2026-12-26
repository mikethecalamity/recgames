"use client";

import { Icon } from "@/components/icon";
import { useState } from "react";
import { focusLeft, StatusText, type RowStatus } from "@/components/autosave";
import { Card, Field, Input, Select } from "@/components/ui";
import { doubleBooked } from "@/lib/games/playoffs";
import { beforeEnd, type RegularEnd } from "@/lib/games/season-playoffs";
import { movePlayoffGame, resetPlayoffGames } from "./actions";
import { clock } from "@/lib/games/dates";

export interface PlayoffGame {
  id: string;
  /** "Toilet Bowl · Semifinal 1" */
  name: string;
  home: string;
  away: string;
  ref: string | null;
  /** In the league's time zone; "" until its bracket's dates are picked */
  date: string;
  time: string;
  court: string;
  /** How long it can take */
  minutes: number;
  /** Put where it is by hand */
  moved: boolean;
  /** Why it can't be moved any more: "Scored", or "Off" when cancelled */
  done: string | null;
  warnings: string[];
}

// The schedule builder's look (schedule/builder.tsx)
const chip = "rounded-full border px-3 py-1 text-xs font-medium transition disabled:opacity-50";
const chipOff = `${chip} border-neutral-300 hover:border-emerald-500 dark:border-neutral-700`;
const chipOn = `${chip} border-emerald-600 bg-emerald-600 text-white`;
const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

interface Spot {
  date: string;
  time: string;
  court: string;
}

/** The venue's other game then, if any. Every time is the league's, so they compare as they are. */
const takenBy = (games: PlayoffGame[], id: string, to: Spot) =>
  doubleBooked(
    games.map((g) => {
      const at = g.id === id ? to : g;
      return {
        key: g.id,
        name: g.name,
        startsAt: at.date && at.time && g.done !== "Off" ? `${at.date}T${at.time}:00Z` : null,
        minutes: g.minutes,
        court: at.court || null,
      };
    }),
    new Set([id]),
  )[0]?.text;

/** The season's playoff games by night. Each can be moved by hand, and reset to where the brackets' settings put it. */
export function PlayoffGames({
  seasonId,
  games,
  courts,
  canEdit,
  end,
}: {
  seasonId: string;
  games: PlayoffGame[];
  courts: { id: string; name: string }[];
  canEdit: boolean;
  /** When the regular season is over: playoff games start after it */
  end: RegularEnd | null;
}) {
  // The game being edited, and where it would go
  const [open, setOpen] = useState<({ id: string } & Spot) | null>(null);
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const busy = Object.values(status).some((s) => s.state === "saving");

  async function run(id: string, action: () => Promise<{ error?: string }>) {
    const mark = (s: RowStatus) => setStatus((all) => ({ ...all, [id]: s }));
    mark({ state: "saving" });
    let error: string | undefined;
    try {
      error = (await action()).error;
    } catch {
      error = "Couldn't reach the server. Check your connection and try again.";
    }
    mark(error ? { state: "error", error } : { state: "saved" });
  }

  const edited = open && games.find((g) => g.id === open.id);
  const changed = edited && (open.date !== edited.date || open.time !== edited.time || open.court !== edited.court);
  const early = changed && open.date && open.time && beforeEnd(open.date, open.time, end) ? end!.text : undefined;
  const taken = early ?? (changed ? takenBy(games, open.id, open) : undefined);
  /** Saved when focus leaves the boxes, like the rest of the page, but never onto a venue that's in use then, or before the regular season is over. */
  const keep = () => {
    if (!open || !changed || taken) return;
    const { id, date, time, court } = open;
    void run(id, () => movePlayoffGame(seasonId, id, { date, time, court: court || null }));
  };

  const dated = [...new Set(games.flatMap((g) => g.date || []))].sort();
  const dates = games.some((g) => !g.date) ? [...dated, ""] : dated;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Playoff games</h2>
        {canEdit && games.some((g) => g.moved && !g.done) && (
          <button
            type="button"
            className={chipOff}
            disabled={busy}
            onClick={() => {
              if (!confirm("Put every game you moved back on its default date, time and venue?")) return;
              setOpen(null);
              void run("all", () => resetPlayoffGames(seasonId, null));
            }}
          >
            Reset all
          </button>
        )}
      </div>
      <p className="text-sm text-neutral-500">
        The brackets&apos; dates and start times above place these. Move a game with Edit; it stays there until you reset it. A game
        can&apos;t start before the ones its teams come from are over.
      </p>
      <div role="status">
        <StatusText status={status.all ?? { state: "idle" }} />
      </div>
      {dates.map((date) => (
        <Card key={date} title={date ? day(date) : "No date yet"}>
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {games
              .filter((g) => g.date === date)
              .map((g) => (
                <li key={g.id} className={`py-2 ${g.warnings.length ? "border-l-4 border-l-amber-500 pl-2" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-neutral-500">
                        {g.time ? clock(g.time) : "No time"} · {courts.find((c) => c.id === g.court)?.name ?? "No venue"} · {g.name}
                        {g.moved && " · Moved"}
                      </p>
                      <p className="text-sm">
                        {g.home} <span className="text-neutral-500">vs</span> {g.away}
                      </p>
                      {g.ref && <p className="text-xs text-neutral-500">Ref: {g.ref}</p>}
                      {g.warnings.map((w) => (
                        <p key={w} className="text-xs text-amber-700 dark:text-amber-400">
                          <Icon name="warning" label="Warning" /> {w}
                        </p>
                      ))}
                    </div>
                    {g.done ? (
                      <span className="shrink-0 text-xs text-neutral-500">
                        <Icon name="lock" label="Locked" /> {g.done}
                      </span>
                    ) : (
                      canEdit && (
                        <div className="flex shrink-0 items-center gap-1">
                          {g.moved && (
                            <button
                              type="button"
                              className={chipOff}
                              disabled={busy}
                              aria-label={`Reset ${g.name}`}
                              onClick={() => {
                                setOpen(null);
                                void run(g.id, () => resetPlayoffGames(seasonId, g.id));
                              }}
                            >
                              Reset
                            </button>
                          )}
                          <button
                            type="button"
                            className={open?.id === g.id ? chipOn : chipOff}
                            disabled={open?.id === g.id && !!taken}
                            aria-expanded={open?.id === g.id}
                            aria-label={`${open?.id === g.id ? "Done with" : "Edit"} ${g.name}`}
                            onClick={() => setOpen(open?.id === g.id ? null : { id: g.id, date: g.date, time: g.time, court: g.court })}
                          >
                            {open?.id === g.id ? "Done" : "Edit"}
                          </button>
                        </div>
                      )
                    )}
                  </div>
                  {open?.id === g.id && !g.done && (
                    <div onBlur={(e) => focusLeft(e) && keep()}>
                      <div className="grid gap-3 pt-2 sm:grid-cols-3">
                        <Field label="Date">
                          <Input type="date" value={open.date} onChange={(e) => setOpen({ ...open, date: e.target.value })} />
                        </Field>
                        <Field label="Time">
                          <Input type="time" value={open.time} onChange={(e) => setOpen({ ...open, time: e.target.value })} />
                        </Field>
                        <Field label="Venue">
                          <Select value={open.court} onChange={(e) => setOpen({ ...open, court: e.target.value })}>
                            <option value="">No venue</option>
                            {courts.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      {taken && (
                        <p role="alert" className="pt-2 text-xs text-red-600 dark:text-red-400">
                          {taken} Pick another time or venue to save it, or{" "}
                          <button type="button" className="font-medium underline" onClick={() => setOpen(null)}>
                            leave it as it was
                          </button>
                          .
                        </p>
                      )}
                    </div>
                  )}
                  <div role="status">
                    <StatusText status={status[g.id] ?? { state: "idle" }} />
                  </div>
                </li>
              ))}
          </ul>
        </Card>
      ))}
    </section>
  );
}
