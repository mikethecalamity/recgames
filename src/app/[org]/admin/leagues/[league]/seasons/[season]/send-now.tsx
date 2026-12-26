"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { shortNight } from "@/lib/games/scorecard-send";
import type { RefChoice } from "@/lib/scorecards";
import { CHOSE } from "../../refs/chose";
import { loadRefsToSend, sendScorecardsNow } from "./send-now-actions";

type Way = "text" | "email";
const WAYS: { way: Way; label: string; has: "phone" | "email" }[] = [
  { way: "text", label: "Text", has: "phone" },
  { way: "email", label: "Email", has: "email" },
];
const OFFLINE = "Couldn't reach the server. Check your connection, then try again.";

/**
 * The backup for game night: pick refs, and text or email (or both) for each, and their scorecards go out now.
 *
 * With `ask` (the Referees page), it's about refs put on a night under way who haven't been sent theirs: a line for them, and
 * it opens by itself, with them picked, as soon as one is added (Mike, Dec 26).
 */
export function SendScorecardsNow({
  leagueId,
  seasonId,
  ask,
  auto = false,
}: {
  leagueId: string;
  seasonId: string;
  ask?: { id: string; name: string }[];
  /** The season sends scorecards by itself, so anyone without one is worth a line. Else only who was just picked here */
  auto?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<{ night: string; textsOff: boolean; refs: RefChoice[] } | null>(null);
  // "text:<ref>" and "email:<ref>"
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<{ error?: boolean; lines: string[] } | null>(null);
  const [pending, start] = useTransition();

  const can = (r: RefChoice, way: Way) => (way === "text" ? r.phone && !data?.textsOff : r.email);
  const all = (way: Way) => (data?.refs ?? []).filter((r) => can(r, way)).map((r) => `${way}:${r.officialId}`);
  const set = (keys: string[], on: boolean) => {
    const next = new Set(picked);
    for (const k of keys)
      if (on) next.add(k);
      else next.delete(k);
    setPicked(next);
    setNote(null);
  };

  function open(ids: string[] = []) {
    setData(null);
    setNote(null);
    setPicked(new Set());
    dialog.current?.showModal();
    start(async () => {
      try {
        const r = await loadRefsToSend(leagueId, seasonId);
        if ("error" in r) setNote({ error: true, lines: [r.error] });
        else {
          setData(r);
          setPicked(new Set(r.refs.flatMap((x) => (ids.includes(x.officialId) ? x.usual.map((way) => `${way}:${x.officialId}`) : []))));
        }
      } catch {
        setNote({ error: true, lines: [OFFLINE] });
      }
    });
  }
  // Who was picked with the chips on this page, so time passing never opens it
  const [chosen, setChosen] = useState<string[]>([]);
  const asks = !!ask;
  useEffect(() => {
    if (!asks) return;
    const chose = (e: Event) => setChosen((all) => [...all, (e as CustomEvent<string>).detail]);
    window.addEventListener(CHOSE, chose);
    return () => window.removeEventListener(CHOSE, chose);
  }, [asks]);
  const owed = (ask ?? []).map((r) => r.id).join();
  const known = useRef(owed);
  const added = useEffectEvent((now: string) => {
    const ids = now.split(",").filter((id) => chosen.includes(id) && !known.current.includes(id));
    known.current = now;
    if (ids.length) open(ids);
  });
  useEffect(() => added(owed), [owed]);
  const waiting = (ask ?? []).filter((r) => auto || chosen.includes(r.id));

  function send() {
    if (!data) return;
    setNote(null);
    start(async () => {
      try {
        const r = await sendScorecardsNow(
          leagueId,
          seasonId,
          data.night,
          data.refs.map((x) => ({
            officialId: x.officialId,
            text: picked.has(`text:${x.officialId}`),
            email: picked.has(`email:${x.officialId}`),
          })),
          !!ask,
        );
        if ("error" in r) return setNote({ error: true, lines: [r.error] });
        setNote({ error: r.failed.length > 0, lines: [`Sent ${r.sent}.`, ...r.failed.map((f) => `Not sent to ${f}`)] });
        // What went isn't sent again by a second tap
        setPicked(new Set());
      } catch {
        // It may have gone: the season's Scores page lists what was sent
        setNote({ error: true, lines: ["No answer from the server. Check Scorecards sent on the Scores page before sending again."] });
      }
    });
  }

  const box = "h-5 w-5 accent-emerald-600 disabled:opacity-30";
  return (
    <>
      {!ask ? (
        <button type="button" onClick={() => open()} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
          Send scorecards now
        </button>
      ) : (
        waiting.length > 0 && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            {waiting.map((r) => r.name).join(", ")} {waiting.length === 1 ? "hasn't" : "haven't"} been sent tonight&apos;s scorecard.{" "}
            <button type="button" onClick={() => open(waiting.map((r) => r.id))} className="font-medium underline">
              Send it now
            </button>
          </p>
        )
      )}
      <dialog
        ref={dialog}
        aria-label="Send scorecards now"
        className="m-auto max-h-[90dvh] w-[min(28rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-neutral-200 bg-background p-4 text-foreground backdrop:bg-black/50 dark:border-neutral-800"
      >
        <div className="space-y-4">
          <h2 className="text-lg font-semibold">Send scorecards now</h2>
          {!data && pending && <p className="text-sm text-neutral-500">Loading…</p>}
          {data && (
            <>
              <p className="text-sm text-neutral-500">
                For {shortNight(data.night)}. They go out right away, and those refs don&apos;t get the automatic one after it.
              </p>
              {data.textsOff && <p className="text-xs text-neutral-500">Texting is off for this organization, so only email can go.</p>}
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800">
                    <th scope="col" className="py-2 text-left font-medium">
                      Ref
                    </th>
                    {WAYS.map(({ way, label }) => {
                      const keys = all(way);
                      return (
                        <th key={way} scope="col" className="w-16 py-2 font-medium">
                          <label className="flex flex-col items-center gap-1">
                            {label}
                            <input
                              type="checkbox"
                              aria-label={`${label} every ref`}
                              className={box}
                              disabled={pending || !keys.length}
                              checked={keys.length > 0 && keys.every((k) => picked.has(k))}
                              onChange={(e) => set(keys, e.target.checked)}
                            />
                          </label>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {data.refs.map((r) => (
                    <tr key={r.officialId}>
                      <th scope="row" className="py-2 pr-2 text-left font-normal break-words">
                        {r.name}
                        <span className="block text-xs text-neutral-500">
                          {[
                            r.games ? `${r.games} game${r.games === 1 ? "" : "s"}` : "No games that night",
                            !r.phone && !r.email && "no phone or email",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </th>
                      {WAYS.map(({ way, label, has }) => (
                        <td key={way} className="py-2 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${label} ${r.name}`}
                            title={r[has] ? undefined : `No ${has} on file`}
                            className={box}
                            disabled={pending || !can(r, way)}
                            checked={picked.has(`${way}:${r.officialId}`)}
                            onChange={(e) => set([`${way}:${r.officialId}`], e.target.checked)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {note && (
            <div
              role="status"
              className={`text-sm ${note.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}
            >
              {note.lines.map((l, i) => (
                <p key={i} className="break-words">
                  {l}
                </p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="rounded-lg px-4 py-2 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Close
            </button>
            {data && (
              <button
                type="button"
                onClick={send}
                disabled={pending || !picked.size}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {pending ? "Sending…" : picked.size ? `Send ${picked.size}` : "Send"}
              </button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
