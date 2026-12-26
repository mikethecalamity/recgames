"use client";

import { useRef, useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { SetBoxes } from "@/components/set-boxes";
import { openRows, rowsScore, scoreRows, scoreText } from "@/lib/games/link-page";
import { checkScore, type Score } from "@/lib/games/scorecard";
import type { MatchFormat } from "@/lib/games/sets";
import { reportScore } from "./dispute-actions";

export interface NotRightProps {
  matchId: string;
  home: string;
  away: string;
  score: Score;
  format: MatchFormat;
  setWord: string;
}

/** A small "Not right?" on a finished game, opening a box to send the right score to the admins. */
export function NotRight(props: NotRightProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="-my-2 py-2 text-xs text-neutral-500 underline-offset-2 hover:underline"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Not right?
      </button>
      <dialog
        ref={dialog}
        aria-label={`Not right? ${props.home} vs ${props.away}`}
        onClose={() => setOpen(false)}
        className="m-auto max-h-[90dvh] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-neutral-200 bg-background p-4 text-foreground backdrop:bg-black/50 dark:border-neutral-800"
      >
        {open && <DisputeForm {...props} close={() => dialog.current?.close()} />}
      </dialog>
    </>
  );
}

export function DisputeForm({ matchId, home, away, score, format, setWord, close }: NotRightProps & { close: () => void }) {
  const [rows, setRows] = useState(() => scoreRows(score, format.sets));
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  function send(e: React.FormEvent) {
    e.preventDefault();
    const check = checkScore(rowsScore(rows.slice(0, openRows(rows, format))), format, { complete: true });
    if ("error" in check) return setError(check.error);
    if (!name.trim()) return setError("Enter your name.");
    setError("");
    start(async () => {
      try {
        const r = await reportScore({ matchId, score: check.score, name, note, website });
        if ("error" in r) setError(r.error);
        else setSent(true);
      } catch {
        setError("Couldn't send. Check your connection, then try again.");
      }
    });
  }

  const button = "min-h-11 rounded-lg px-5 text-sm font-medium transition disabled:opacity-50";
  if (sent)
    return (
      <div className="space-y-3">
        <p role="status">Thanks. An admin will take a look.</p>
        <button type="button" onClick={close} className={`${button} bg-emerald-600 text-white`}>
          Close
        </button>
      </div>
    );
  return (
    <form onSubmit={send} className="space-y-3">
      <h2 className="text-lg font-semibold">What was the score?</h2>
      <p className="text-sm break-words">
        <span className="text-neutral-500">Now: </span>
        <span className="font-semibold tabular-nums">{scoreText(score, home, away)}</span>
      </p>
      <SetBoxes home={home} away={away} rows={rows} setWord={setWord} disabled={pending} open={openRows(rows, format)} onChange={setRows} />
      <input
        aria-label="Your name"
        placeholder="Your name"
        autoComplete="name"
        maxLength={100}
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`${inputClass} w-full`}
      />
      <textarea
        aria-label="Note (optional)"
        placeholder="Note (optional)"
        maxLength={500}
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className={`${inputClass} w-full`}
      />
      <input
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        className="absolute -left-[9999px]"
      />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={close} className={`${button} border border-neutral-300 dark:border-neutral-700`}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={`${button} bg-emerald-600 text-white`}>
          {pending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
