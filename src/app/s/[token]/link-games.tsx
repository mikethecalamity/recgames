"use client";

import { useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { SetBoxes } from "@/components/set-boxes";
import { arrangeCards, cardMode, cardState, rowsScore, scoreRows, scoreText, STATE_LABEL, type LinkCard } from "@/lib/games/link-page";
import { checkScore } from "@/lib/games/scorecard";
import type { LinkPageData } from "@/lib/scores";
import { confirmFromLink, disputeFromLink, saveFromLink } from "./actions";

const primary =
  "min-h-11 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-40";
const secondary =
  "min-h-11 rounded-lg border border-neutral-300 px-4 text-sm font-medium transition hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800";

/** The whole link page, from its data (null: the link is no good). */
export function LinkGames({ token, data }: { token: string; data: LinkPageData | null }) {
  if (!data) return <p className="py-10 text-center">This link isn&apos;t working. Ask your league admin for a new one.</p>;
  const { person, cards, today } = data;
  const items = arrangeCards(cards, today);
  return (
    <>
      <header>
        <h1 className="text-2xl font-bold break-words">{person.name}</h1>
        <p className="text-sm text-neutral-500 break-words">
          {person.role === "ref" ? "Reffing" : `${person.team}${person.role === "captain" ? " · Captain" : ""}`} · {person.league} ·{" "}
          {person.season}
        </p>
      </header>
      {items.length === 0 && <p className="text-neutral-500">No games on this night.</p>}
      {/* One list, so a card keeps what's typed when it moves between sections */}
      <ul className="space-y-3">
        {items.map((item) =>
          "heading" in item ? (
            <li key={item.heading} className="pt-2 text-lg font-semibold">
              {item.heading}
            </li>
          ) : (
            <Card key={item.card.id} token={token} card={item.card} isRef={person.role === "ref"} />
          ),
        )}
      </ul>
    </>
  );
}

function Card({ token, card, isRef }: { token: string; card: LinkCard; isRef: boolean }) {
  const { home, away, format } = card;
  const saved = JSON.stringify(card.score);
  const [rows, setRows] = useState(() => scoreRows(card.score, format.sets));
  const [was, setWas] = useState(saved);
  const [dirty, setDirty] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const [note, setNote] = useState("");
  const [forfeit, setForfeit] = useState<"" | "home" | "away">("");
  const [message, setMessage] = useState<{ error?: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // Someone else changed it: show theirs, unless something is typed here (then it's shown above the boxes)
  if (was !== saved) {
    setWas(saved);
    if (!dirty) setRows(scoreRows(card.score, format.sets));
  }

  const state = cardState(card);
  const mode = disputing ? "dispute" : cardMode(card);
  const score = forfeit ? { status: "forfeit", forfeit } : rowsScore(rows);
  const check = checkScore(score, format, { complete: true, rules: card.rules });
  const warnings = dirty && "warnings" in check ? check.warnings : [];
  const hasScore = card.score.status === "forfeit" || card.score.sets.length > 0;

  function run(work: () => Promise<{ error: string } | object>, done: string) {
    setMessage(null);
    start(async () => {
      try {
        const r = await work();
        if ("error" in r) return setMessage({ error: true, text: String(r.error) });
        setMessage({ text: done });
        // What was typed into "That's not right" isn't the score: don't leave it in the boxes
        if (disputing) setRows(scoreRows(card.score, format.sets));
        setDirty(false);
        setDisputing(false);
        setForfeit("");
      } catch {
        setMessage({ error: true, text: "Couldn't save. Check your connection, then try again." });
      }
    });
  }
  function send() {
    if ("error" in check) return setMessage({ error: true, text: check.error });
    if (mode === "dispute") run(() => disputeFromLink(token, card.id, check.score, note), "Sent. An admin will take a look.");
    else run(() => saveFromLink(token, card.id, check.score), "Saved.");
  }

  const boxes = (
    <SetBoxes
      home={home}
      away={away}
      rows={rows}
      setWord={card.setWord}
      disabled={pending || !!forfeit}
      onChange={(r) => {
        setRows(r);
        setDirty(true);
        setMessage(null);
      }}
    />
  );

  return (
    <li
      className={`space-y-3 rounded-xl border p-4 ${state === "check" ? "border-amber-400 dark:border-amber-600" : "border-neutral-200 dark:border-neutral-800"}`}
    >
      <p className="flex flex-wrap justify-between gap-x-3 text-xs text-neutral-500">
        <span>{[card.playoffs && "Playoffs", card.time, card.court].filter(Boolean).join(" · ")}</span>
        <span className="font-semibold">{STATE_LABEL[state]}</span>
      </p>
      {mode !== "edit" && (
        <p className="font-semibold break-words">
          {home} <span className="font-normal text-neutral-500">vs</span> {away}
        </p>
      )}
      {(mode !== "edit" || dirty || card.score.status === "forfeit") && hasScore && (
        <p className="text-sm break-words">
          <span className="text-neutral-500">{mode === "view" ? "Score: " : "Now: "}</span>
          <span className="font-semibold tabular-nums">{scoreText(card.score, home, away)}</span>
        </p>
      )}
      {(mode === "edit" || mode === "dispute") && boxes}
      {mode === "edit" && isRef && (
        <select
          aria-label={`Forfeit, ${home} vs ${away}`}
          value={forfeit}
          disabled={pending}
          onChange={(e) => {
            setForfeit(e.target.value as typeof forfeit);
            setDirty(!!e.target.value);
          }}
          className={`${inputClass} min-h-11 w-full`}
        >
          <option value="">Played</option>
          {/* The value is who wins */}
          <option value="away">{home} forfeited</option>
          <option value="home">{away} forfeited</option>
        </select>
      )}
      {mode === "dispute" && (
        <textarea
          aria-label="Note (optional)"
          placeholder="Note (optional)"
          maxLength={500}
          rows={2}
          value={note}
          disabled={pending}
          onChange={(e) => setNote(e.target.value)}
          className={`${inputClass} w-full`}
        />
      )}
      {warnings.map((w) => (
        <p key={w} className="text-xs text-amber-700 dark:text-amber-400">
          ⚠ {w}
        </p>
      ))}
      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={`text-sm ${message.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}
        >
          {message.text}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {mode === "check" && (
          <button
            type="button"
            className={primary}
            disabled={pending}
            onClick={() => run(() => confirmFromLink(token, card.id, card.score), "Confirmed.")}
          >
            {pending ? "Saving…" : "Confirm"}
          </button>
        )}
        {mode !== "dispute" && mode !== "edit" && card.canDispute && (
          <button type="button" className={secondary} disabled={pending} onClick={() => setDisputing(true)}>
            That&apos;s not right
          </button>
        )}
        {mode === "dispute" && (
          <button
            type="button"
            className={secondary}
            disabled={pending}
            onClick={() => {
              setDisputing(false);
              setRows(scoreRows(card.score, format.sets));
              setDirty(false);
              setMessage(null);
            }}
          >
            Cancel
          </button>
        )}
        {(mode === "edit" || mode === "dispute") && (
          <button type="button" className={primary} disabled={pending || !dirty} onClick={send}>
            {pending ? "Saving…" : mode === "dispute" ? "Send" : "Save"}
          </button>
        )}
      </div>
      {card.ref && <p className="text-xs text-neutral-500">Ref: {card.ref}</p>}
    </li>
  );
}
