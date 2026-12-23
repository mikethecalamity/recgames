"use client";

import { useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { Card, Checkbox, Field, Input, Radio, Select } from "@/components/ui";
import {
  audience,
  changeMessage,
  changeText,
  dayName,
  MESSAGE_MAX,
  planChange,
  planKey,
  type Change,
  type ChangeNight,
  type People,
} from "@/lib/games/night-change";
import { shortNight, type SendBy } from "@/lib/games/scorecard-send";
import type { NightChange } from "./actions";

const count = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** Pick a night, what happens to it, and what the players are told; one button does both. */
export function NightForm({
  nights,
  people,
  reachable,
  today,
  league,
  link,
  by,
  version,
  save,
}: {
  nights: ChangeNight[];
  people: People;
  /** Player ids with a phone or email this season sends to */
  reachable: string[];
  today: string;
  league: string;
  link: string | null;
  by: SendBy;
  version: number;
  save: (input: NightChange) => Promise<{ error?: string; message?: string }>;
}) {
  const open = nights.filter((n) => n.games.length);
  const [id, setId] = useState((open.find((n) => n.date >= today) ?? open.at(-1))?.id);
  const [kind, setKind] = useState<Change["kind"]>("move");
  const [to, setTo] = useState("");
  const [playoffs, setPlayoffs] = useState<boolean>();
  const [tell, setTell] = useState(true);
  const [refs, setRefs] = useState(true);
  /** What the admin typed; null follows the choices above */
  const [typed, setTyped] = useState<string | null>(null);
  const [note, setNote] = useState<{ error?: string; message?: string }>({});
  const [pending, start] = useTransition();

  // After a change the night may have no games left to move
  const night = open.find((n) => n.id === id) ?? open[0];
  const result = note.message && (
    <p
      role="status"
      className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
    >
      ✓ {note.message}
    </p>
  );
  if (!night)
    return (
      <>
        {result}
        <Card>
          <p className="text-sm text-neutral-500">No games left to move. They show up here once there&apos;s a schedule.</p>
        </Card>
      </>
    );
  const change: Change = kind === "move" ? { kind, to } : { kind };
  const plan = planChange(nights, night.id, change, today, playoffs);
  const ok = !("error" in plan);
  const message = typed ?? (ok ? changeMessage(night, change, plan) : "");
  const players = ok ? audience(nights, plan, people, false) : [];
  const told = ok && refs ? audience(nights, plan, people, true) : players;
  const refCount = ok ? audience(nights, plan, people, true).length - players.length : 0;
  const missing = told.filter((p) => !reachable.includes(p)).length;
  const day = dayName(night.date);

  /** A different change starts the answers and the message over */
  const pick = (set: () => void) => {
    set();
    setPlayoffs(undefined);
    setTyped(null);
    setNote({});
  };
  const options: { kind: Change["kind"]; label: string; hint: string }[] = [
    { kind: "move", label: "Move it to another date", hint: "Only this night's games move. They keep their times and places." },
    night.playoffs
      ? { kind: "shift", label: "Move it and the later playoff nights back a week", hint: "The rounds stay in order." }
      : {
          kind: "shift",
          label: `Move every ${day} back a week`,
          hint: `This night goes to the next ${day}, and each ${day} after it moves back too. Other days stay put.`,
        },
    ...(night.playoffs
      ? []
      : [
          {
            kind: "end" as const,
            label: "Move it to the end of the regular season",
            hint: `The week after the last ${day}. The nights in between stay put.`,
          },
          { kind: "cancel" as const, label: "Cancel it", hint: "The games are off and aren't made up." },
        ]),
  ];

  function submit() {
    if (!ok) return;
    if (kind === "cancel" && !confirm(`Cancel ${count(night.games.length, "game")} on ${shortNight(night.date)}?`)) return;
    setNote({});
    start(async () => {
      try {
        const r = await save({
          nightId: night.id,
          change,
          version,
          playoffs,
          shown: planKey(plan),
          ...(tell && { tell: { message, refs } }),
        });
        setNote(r);
        if (!r.error) {
          setTyped(null);
          setTo("");
          setPlayoffs(undefined);
          setKind("move");
        }
      } catch {
        setNote({ error: "No answer, so it may or may not have worked. Reload the page and look before trying again." });
      }
    });
  }

  return (
    <>
      {result}
      <Card title="Which night">
        <Field label="Night">
          <Select
            value={night.id}
            disabled={pending}
            onChange={(e) =>
              pick(() => {
                setId(e.target.value);
                setKind("move");
              })
            }
          >
            {open.map((n) => (
              <option key={n.id} value={n.id}>
                {shortNight(n.date)} · {count(n.games.length, "game")}
                {n.playoffs ? " · playoffs" : ""}
                {n.date < today ? " · not played" : ""}
              </option>
            ))}
          </Select>
        </Field>
        {night.stays && <p className="text-sm text-neutral-500">Games that night with a score, or already cancelled, stay as they are.</p>}
      </Card>
      <Card title="What happens to it">
        <div className="space-y-3">
          {options.map((o) => (
            <Radio
              key={o.kind}
              name="kind"
              label={o.label}
              hint={o.hint}
              checked={kind === o.kind}
              disabled={pending}
              onChange={() => pick(() => setKind(o.kind))}
            />
          ))}
        </div>
        {kind === "move" && (
          <Field label="New date">
            <Input type="date" min={today} value={to} disabled={pending} onChange={(e) => pick(() => setTo(e.target.value))} />
          </Field>
        )}
        {(kind === "shift" || kind === "end") && !night.playoffs && (
          <Playoffs {...{ nights, night, change, today, playoffs, setPlayoffs, pending }} />
        )}
        {!ok
          ? (kind !== "move" || to) && <p className="text-sm text-amber-700 dark:text-amber-400">⚠ {plan.error}</p>
          : plan.moves.length > 0 && (
              <div className="space-y-1 text-sm">
                <p className="font-medium">What moves</p>
                <ul className="space-y-0.5 text-neutral-600 tabular-nums dark:text-neutral-300">
                  {plan.moves.map((m) => (
                    <li key={m.id}>
                      {shortNight(m.from)} → <span className="font-medium">{shortNight(m.to)}</span>
                      {nights.find((n) => n.id === m.id)!.playoffs && " · playoffs"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
      </Card>
      {ok && (
        <Card title="Tell the players">
          <Checkbox label="Send players a message" checked={tell} disabled={pending} onChange={(e) => setTell(e.target.checked)} />
          {tell && (
            <>
              {refCount > 0 && (
                <Checkbox
                  label={`Also the refs (${refCount})`}
                  checked={refs}
                  disabled={pending}
                  onChange={(e) => setRefs(e.target.checked)}
                />
              )}
              <div>
                <Field label="Message">
                  <textarea
                    rows={4}
                    maxLength={MESSAGE_MAX}
                    value={message}
                    disabled={pending}
                    onChange={(e) => setTyped(e.target.value)}
                    className={`${inputClass} w-full`}
                  />
                </Field>
                {typed !== null && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setTyped(null)}
                    className="mt-1 text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    Use the suggested message
                  </button>
                )}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">What they get</p>
                {by !== "email" && <Preview kind="Text">{changeText(league, message, link)}</Preview>}
                <Preview kind={by === "text" ? "Email, for anyone without a phone" : "Email"}>
                  <span className="mb-1 block font-semibold">
                    {league}: {shortNight(night.date)} games
                  </span>
                  {message}
                  {link && <span className="mt-1 block font-medium text-emerald-700 dark:text-emerald-400">See the schedule</span>}
                </Preview>
              </div>
              <p className="text-sm text-neutral-500">
                Goes to {count(told.length - missing, "person", "people")}.
                {missing > 0 && (
                  <span className="text-amber-700 dark:text-amber-400">
                    {" "}
                    {missing} more can&apos;t be reached: no contact info on file.
                  </span>
                )}
              </p>
            </>
          )}
        </Card>
      )}
      <div className="space-y-2">
        {note.error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {note.error}
          </p>
        )}
        <button
          type="button"
          disabled={!ok || pending || (tell && !message.trim())}
          onClick={submit}
          className={`w-full rounded-lg px-5 py-3 text-sm font-semibold text-white transition disabled:opacity-40 sm:w-auto ${
            kind === "cancel" ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"
          }`}
        >
          {pending ? "Working…" : `${kind === "cancel" ? "Cancel the night" : "Move it"}${tell ? " and send" : ""}`}
        </button>
      </div>
    </>
  );
}

/** Whether the playoffs move too: asked whenever the regular season gets longer. */
function Playoffs({
  nights,
  night,
  change,
  today,
  playoffs,
  setPlayoffs,
  pending,
}: {
  nights: ChangeNight[];
  night: ChangeNight;
  change: Change;
  today: string;
  playoffs: boolean | undefined;
  setPlayoffs: (v: boolean) => void;
  pending: boolean;
}) {
  if (!nights.some((n) => n.playoffs && !n.off && n.games.length))
    return (
      <p className="text-sm text-neutral-500">The playoffs aren&apos;t on the schedule yet. Check their dates on the Playoffs page.</p>
    );
  // Asked with "yes", so the dates show even while a "no" doesn't fit
  const plan = planChange(nights, night.id, change, today, true);
  if ("error" in plan || !plan.playoffs) return null;
  const { from, to, must } = plan.playoffs;
  return (
    <Checkbox
      label={`Move the playoffs too: ${shortNight(from)} → ${shortNight(to)}`}
      hint={must ? "They'd start before the regular season ends otherwise." : "There's room, so they can stay where they are."}
      checked={playoffs ?? must}
      disabled={pending}
      onChange={(e) => setPlayoffs(e.target.checked)}
    />
  );
}

function Preview({ kind, children }: { kind: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs text-neutral-500">{kind}</p>
      <div className="max-w-md rounded-2xl rounded-bl-sm bg-neutral-100 px-4 py-3 text-sm break-words whitespace-pre-wrap dark:bg-neutral-800">
        {children}
      </div>
    </div>
  );
}
