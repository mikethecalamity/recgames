"use client";

import { useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { CopyIcon } from "@/components/copy-icon";
import { getScoreLink, sendScoreLink, turnOffScoreLink } from "./actions";

/** One person's link: a captain's or player's for the picked night, a ref's for their next one. Show, copy, email or turn off. */
export function LinkRow({
  leagueId,
  seasonId,
  playerId,
  officialId,
  night,
  name,
  captain,
  linkId,
  hasEmail,
}: {
  leagueId: string;
  seasonId: string;
  /** A captain or player, or (with officialId) a ref */
  playerId?: string;
  officialId?: string;
  /** Left out: their next night */
  night?: string;
  name: string;
  captain?: boolean;
  linkId: string | null;
  hasEmail: boolean;
}) {
  const who = officialId ? { officialId } : { playerId: playerId! };
  const [url, setUrl] = useState("");
  const [note, setNote] = useState<{ error?: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (work: () => Promise<void>) => {
    setNote(null);
    start(async () => {
      try {
        await work();
      } catch {
        setNote({ error: true, text: "Couldn't do that. Check your connection, then try again." });
      }
    });
  };
  const link = "rounded-lg px-2 py-2 text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400";
  return (
    <li className="space-y-1 py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="min-w-0 truncate text-sm">
          {name}
          {captain && <span className="text-neutral-500"> · Captain</span>}
        </span>
        <span className="flex shrink-0">
          <button
            type="button"
            disabled={pending}
            className={link}
            onClick={() =>
              run(async () => {
                const r = await getScoreLink(leagueId, seasonId, who, night);
                if ("error" in r) setNote({ error: true, text: r.error });
                else setUrl(r.url);
              })
            }
          >
            Link
          </button>
          {hasEmail && (
            <button
              type="button"
              disabled={pending}
              className={link}
              onClick={() =>
                run(async () => {
                  const r = await sendScoreLink(leagueId, seasonId, who, night);
                  setNote(r.error ? { error: true, text: r.error } : { text: "Emailed." });
                })
              }
            >
              Email
            </button>
          )}
          {linkId && (
            <button
              type="button"
              disabled={pending}
              className={`${link} !text-red-600 dark:!text-red-400`}
              onClick={() =>
                run(async () => {
                  const r = await turnOffScoreLink(leagueId, linkId);
                  setUrl("");
                  setNote(r.error ? { error: true, text: r.error } : { text: "Turned off." });
                })
              }
            >
              Turn off
            </button>
          )}
        </span>
      </div>
      {url && (
        <div className="flex items-center gap-1">
          <input
            readOnly
            value={url}
            aria-label={`${name}'s link`}
            onFocus={(e) => e.target.select()}
            className={`${inputClass} w-full text-sm`}
          />
          <CopyIcon text={url} label={`Copy ${name}'s link`} />
        </div>
      )}
      {note && (
        <p role="status" className={`text-xs ${note.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
          {note.text}
        </p>
      )}
    </li>
  );
}
