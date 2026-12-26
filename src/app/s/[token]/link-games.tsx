"use client";

import { Icon } from "@/components/icon";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, useTransition, type ReactNode } from "react";
import { focusLeft, inputClass } from "@/components/autosave";
import { SetBoxes } from "@/components/set-boxes";
import {
  arrangeCards,
  cardMode,
  cardPill,
  cardState,
  dayLabel,
  draftText,
  entryHint,
  matchNumbers,
  openRows,
  pageTitle,
  readDraft,
  rowsScore,
  savedText,
  scoreRows,
  scoreText,
  type LinkCard,
  type Tone,
} from "@/lib/games/link-page";
import { checkScore } from "@/lib/games/scorecard";
import type { LinkPageData } from "@/lib/scores";
import { OpenOnTime } from "./follow";
import { confirmFromLink, disputeFromLink, saveFromLink } from "./actions";

const primary =
  "h-11 flex-1 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-40";
const secondary =
  "h-11 flex-1 rounded-lg border border-neutral-300 px-4 text-sm font-medium transition hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:hover:bg-neutral-800";
const TONES: Record<Tone, string> = {
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  gray: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300",
};

/** The whole link page, from its data (null: the link is no good). */
export function LinkGames({ token, data }: { token: string; data: LinkPageData | null }) {
  if (!data) return <p className="py-10 text-center">This link isn&apos;t working. Ask your league admin for a new one.</p>;
  const { person, cards, today, night } = data;
  const items = arrangeCards(cards, today);
  const numbers = matchNumbers(cards);
  // Someone may still have a score to check
  const hint = cards.some((c) => c.toCheck) ? entryHint(cards) : (person.note ?? entryHint(cards, person.role === "ref"));
  const who =
    person.role === "ref" ? `Ref: ${person.name}` : `${person.name}, ${person.team}${person.role === "captain" ? " (captain)" : ""}`;
  return (
    <>
      <header>
        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">RecGames</p>
        <h1 className="text-2xl font-bold">{pageTitle(night, today, cards)}</h1>
        <p className="text-sm break-words text-neutral-500">
          {dayLabel(night)} · {person.league} · {who}
        </p>
        {hint && <p className="mt-2 text-xs text-neutral-500">{hint}</p>}
      </header>
      <OpenOnTime at={cards.map((c) => (c.off || c.pending ? null : c.opensAt))} />
      {items.length === 0 && <p className="text-neutral-500">No games on this night.</p>}
      {/* One list, so a card keeps what's typed when it moves between sections */}
      <ul className="space-y-3">
        {items.map((item) =>
          "heading" in item ? (
            <li key={item.heading} className="pt-2 text-lg font-semibold">
              {item.heading}
            </li>
          ) : (
            // New teams start the card over, so a score typed for the old ones can't go to them
            <Card
              key={[item.card.id, item.card.home, item.card.away].join()}
              token={token}
              card={item.card}
              number={numbers.get(item.card.id)!}
              isRef={person.role === "ref"}
              auto={person.role === "ref"}
            />
          ),
        )}
      </ul>
    </>
  );
}

/** "Score any game", from a ref's link: every night, the latest one played open, each game with its score to enter or change. */
export function SeasonGames({ token, data }: { token: string; data: LinkPageData | null }) {
  if (!data) return <LinkGames token="" data={null} />;
  const { cards, today, person } = data;
  const numbers = matchNumbers(cards);
  const nights = [...Map.groupBy(cards, (c) => c.date)].sort(([a], [b]) => (a ?? "9999").localeCompare(b ?? "9999"));
  const open = nights.findLast(([date]) => date && date <= today)?.[0] ?? nights[0]?.[0];
  return (
    <>
      <header>
        <Link href={`/s/${token}`} className="text-sm text-neutral-500 hover:underline">
          ← Your games
        </Link>
        <h1 className="text-2xl font-bold">Score any game</h1>
        <p className="text-sm break-words text-neutral-500">
          {person.league} · {person.season} · Ref: {person.name}
        </p>
        <p className="mt-2 text-xs text-neutral-500">{person.note ?? "Tap a game to enter or change its score. It saves by itself."}</p>
      </header>
      <OpenOnTime at={cards.map((c) => (c.off || c.pending ? null : c.opensAt))} />
      {nights.length === 0 && <p className="text-neutral-500">No games yet.</p>}
      {nights.map(([date, list]) => {
        const missing = list.filter((c) => c.started && !c.off && !c.pending && c.result === "none").length;
        return (
          <details key={date ?? "none"} open={date === open} className="rounded-xl border border-neutral-200 p-3 dark:border-neutral-800">
            <summary className="cursor-pointer font-semibold">
              {dayLabel(date)}
              <span className={`ml-2 text-sm font-normal ${missing ? "text-amber-700 dark:text-amber-400" : "text-neutral-500"}`}>
                {missing ? `${missing} without a score` : `${list.length} ${list.length === 1 ? "game" : "games"}`}
              </span>
            </summary>
            <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
              {list.map((c) => (
                <ScheduleRow key={c.id} card={c}>
                  {!c.pending && <Card token={token} card={c} number={numbers.get(c.id)!} isRef={false} forfeits auto />}
                </ScheduleRow>
              ))}
            </ul>
          </details>
        );
      })}
    </>
  );
}

/** One line of the schedule: when, where, who and the score. Tapping it opens the game's scorecard (`children`). */
function ScheduleRow({ card, children }: { card: LinkCard; children: ReactNode }) {
  const scored = card.score.status === "forfeit" || card.score.sets.length > 0;
  const line = (
    <span className="min-w-0 flex-1">
      <span className="block text-xs break-words text-neutral-500">
        {[card.time ?? "Time not set", card.court, card.label ?? (card.playoffs && "Playoffs"), card.ref && `Ref: ${card.ref}`]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <span className="block text-sm font-medium break-words">
        {card.home} <span className="font-normal text-neutral-500">vs</span> {card.away}
      </span>
      {(scored || card.off) && (
        <span className="block text-xs break-words text-neutral-500 tabular-nums">
          {card.off ? "Off" : scoreText(card.score, card.home, card.away)}
        </span>
      )}
    </span>
  );
  if (!children) return <li className="py-2 opacity-60">{line}</li>;
  return (
    <li className="py-2">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          {line}
          <span aria-hidden className="shrink-0 text-neutral-400 transition group-open:rotate-180">
            ▾
          </span>
        </summary>
        <ul className="pt-2">{children}</ul>
      </details>
    </li>
  );
}

export function LinkFooter({ until }: { until: string | null }) {
  return (
    <footer className="space-y-1 text-center text-xs text-neutral-500">
      <p>This link is just for you{until ? ` and works until ${until}` : ""}.</p>
      <p>Wrong match or team? Ask your league admin.</p>
    </footer>
  );
}

/** How long after the last change a ref's score saves by itself (Mike, Dec 26), and how long until it tries again with no connection */
const AUTO_SAVE = 2_000;
const RETRY = 8_000;
const ODD_SAVE = 10_000;

function Card({
  token,
  card,
  number,
  isRef,
  forfeits = isRef,
  auto = false,
}: {
  token: string;
  card: LinkCard;
  number: { n: number; of: number };
  /** Their own games: no need to say who the ref is */
  isRef: boolean;
  forfeits?: boolean;
  /** Saves by itself. Only for refs: a captain's or player's score goes to the other team to check */
  auto?: boolean;
}) {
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
  const typed = useRef(0); /* counts changes to the boxes */
  const [savedNow, setSavedNow] = useState<string | null>(null); /* when they saved, this visit */
  const [saving, setSaving] = useState<string | null>(null); /* the score on its way, as text */
  const [quiet, setQuiet] = useState(false); /* saving by itself: the boxes stay open for more typing */
  const [refused, setRefused] = useState(false);
  const [base, setBase] = useState(saved); /* the saved score that what's in the boxes was typed over */
  const [offline, setOffline] = useState(false);
  const draftKey = `score:${[auto ? "ref" : "team", card.id, home, away].join()}`;
  // Someone else changed it: show theirs, unless something is typed here (then it's shown above the boxes)
  if (was !== saved) {
    setWas(saved);
    if (!dirty) setRows(scoreRows(card.score, format.sets));
    if (!dirty || scoreText(card.score, home, away) === saving) setBase(saved);
  }

  const state = cardState(card);
  const mode = disputing ? "dispute" : cardMode(card);
  const open = openRows(rows, format);
  const score = forfeit ? { status: "forfeit", forfeit } : rowsScore(rows.slice(0, open));
  const check = checkScore(score, format, { complete: true, rules: card.rules });
  const warnings = dirty && "warnings" in check ? check.warnings : [];
  const hasScore = card.score.status === "forfeit" || card.score.sets.length > 0;

  function run(work: () => Promise<{ error: string } | object>, done?: string, byItself = false) {
    setMessage(null);
    setQuiet(byItself);
    const sent = typed.current;
    start(async () => {
      try {
        const r = await work();
        setOffline(false);
        if ("error" in r) {
          setRefused(true);
          return setMessage({ error: true, text: String(r.error) });
        }
        setRefused(false);
        // Changed while it was saving: that saves next
        if (typed.current !== sent) return;
        drop();
        if (done) setMessage({ text: done });
        else {
          const at = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
          setSavedNow(at);
        }
        // What was typed into "That's not right" isn't the score: don't leave it in the boxes
        if (disputing) setRows(scoreRows(card.score, format.sets));
        // Left in a locked box, it would come back if that set opened again
        else setRows((all) => all.map((r, i) => (i < open ? r : ["", ""])));
        setDirty(false);
        setDisputing(false);
        setForfeit("");
      } catch {
        setOffline(true);
        setMessage({
          error: true,
          text: auto
            ? "Couldn't save yet. It's kept on this phone, and will try again."
            : "Couldn't save. Check your connection, then try again.",
        });
      }
    });
  }
  function send(byItself = false) {
    if ("error" in check) return setMessage({ error: true, text: check.error });
    if (mode === "dispute") run(() => disputeFromLink(token, card.id, check.score, note), "Sent. An admin will take a look.");
    else {
      setSaving(scoreText(check.score, home, away));
      run(() => saveFromLink(token, card.id, check.score, card.score), undefined, byItself);
    }
  }

  const drop = () => {
    try {
      localStorage.removeItem(draftKey);
    } catch {}
  };
  // A score that was typed here and never saved comes back when the page is opened again
  const restore = useEffectEvent(() => {
    if (mode !== "edit") return;
    try {
      const kept = readDraft(localStorage.getItem(draftKey), card.score, format.sets);
      if (!kept) return drop();
      setRows(kept.rows);
      setBase(kept.base);
      setDirty(true);
    } catch {}
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only copy after mount
  useEffect(() => restore(), []);
  const keep = dirty && mode === "edit" && !forfeit;
  useEffect(() => {
    if (!keep) return;
    try {
      localStorage.setItem(draftKey, draftText(rows, base));
    } catch {}
  }, [keep, draftKey, rows, base]);

  // Refused, or someone else saved this game since: only the Save button may go on
  const hold = auto && keep && (refused || base !== saved);
  const ready = auto && keep && !hold && !pending && "score" in check;
  // A score that looks unfinished ("19-2" on the way to 19-25) waits longer: it would show on the public page
  const wait = offline ? RETRY : warnings.length ? ODD_SAVE : AUTO_SAVE;
  const autoSave = useEffectEvent(() => send(true));
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(autoSave, wait);
    // The phone is put away or the page closed: don't wait
    const away = () => document.visibilityState === "hidden" && autoSave();
    document.addEventListener("visibilitychange", away);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", away);
    };
  }, [ready, rows, wait]);

  const pill = cardPill(card, dirty);
  // In the Save button's place, until a score changes
  const done = !dirty && !pending && mode !== "dispute" && (!!savedNow || (mode === "edit" && hasScore));
  const boxes = (
    <SetBoxes
      home={home}
      away={away}
      rows={rows}
      setWord={card.setWord}
      disabled={(pending && !quiet) || !!forfeit}
      open={open}
      onChange={(r) => {
        typed.current++;
        setRows(r);
        setDirty(true);
        setMessage(null);
        setSavedNow(null);
      }}
    />
  );

  return (
    <li
      // Tapping out of the card saves without the wait (Mike, Dec 26)
      onBlur={(e) => ready && focusLeft(e) && send(true)}
      className={`space-y-3 rounded-xl border p-4 ${state === "check" ? "border-amber-400 dark:border-amber-600" : "border-neutral-200 dark:border-neutral-800"} ${card.pending ? "opacity-60" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[17px] font-bold">{card.time ?? "Time not set"}</p>
          <p className="text-xs break-words text-neutral-500">
            {[card.label ?? (card.playoffs && "Playoffs"), `Match ${number.n} of ${number.of}`, card.court].filter(Boolean).join(" · ")}
          </p>
          {card.ref && !isRef && <p className="text-xs text-neutral-500">Ref: {card.ref}</p>}
        </div>
        <span className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${TONES[pill.tone]}`}>
          {pill.label}
        </span>
      </div>
      {mode !== "edit" && (
        <p className="font-semibold break-words">
          {home} <span className="font-normal text-neutral-500">vs</span> {away}
        </p>
      )}
      {state === "upcoming" && card.opens && <p className="text-xs text-neutral-500">You can enter the score from {card.opens}.</p>}
      {(mode !== "edit" || dirty || card.score.status === "forfeit") && hasScore && (
        <p className="text-sm break-words">
          <span className="text-neutral-500">{mode === "view" ? "Score: " : "Now: "}</span>
          <span className="font-semibold tabular-nums">{scoreText(card.score, home, away)}</span>
        </p>
      )}
      {(mode === "edit" || mode === "dispute") && boxes}
      {mode === "edit" && forfeits && (
        <select
          aria-label={`Forfeit, ${home} vs ${away}`}
          value={forfeit}
          disabled={pending}
          onChange={(e) => {
            setForfeit(e.target.value as typeof forfeit);
            // Back to Played: what's in the boxes counts again
            setDirty(!!e.target.value || scoreRows(card.score, format.sets).join() !== rows.join());
            setSavedNow(null);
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
          <Icon name="warning" label="Warning" /> {w}
        </p>
      ))}
      {hold && !message && (
        <p className="text-xs text-amber-700 dark:text-amber-400">This won&apos;t save by itself. Press Save to replace the saved score.</p>
      )}
      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={`text-sm ${message.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}
        >
          {message.text}
        </p>
      )}
      <div className="flex gap-2 empty:hidden">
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
        {(mode === "edit" || mode === "dispute") && !done && (
          <button type="button" className={primary} disabled={pending || !dirty} onClick={() => send()}>
            {pending ? "Saving…" : mode === "dispute" ? "Send" : `Save match ${number.n}`}
          </button>
        )}
        {done && (
          // The button's height, so the card doesn't jump
          <div role="status" className="flex min-h-11 flex-1 flex-col justify-center text-center text-xs">
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">
              {savedText(savedNow, state === "waiting", card.playoffs)}
            </p>
            {mode === "edit" && (
              <p className="text-neutral-500">{auto ? "Change a score and it saves again." : "Change a score to save again."}</p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
