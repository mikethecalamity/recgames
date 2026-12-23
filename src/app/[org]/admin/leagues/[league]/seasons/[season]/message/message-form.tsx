"use client";

import { useState, useTransition } from "react";
import { inputClass } from "@/components/autosave";
import { Card, Checkbox, Field, Select } from "@/components/ui";
import { MESSAGE_MAX, messageSubject, recipients, type People } from "@/lib/games/night-change";
import type { SendBy } from "@/lib/games/scorecard-send";
import type { Message } from "./actions";
import { count, MessagePreview } from "./message-preview";

/** Who it goes to, what it says, and a button that sends it. */
export function MessageForm({
  teams,
  people,
  reachable,
  league,
  by,
  send,
}: {
  teams: { id: string; name: string }[];
  people: People;
  reachable: string[];
  league: string;
  by: SendBy;
  send: (input: Message) => Promise<{ error?: string; message?: string }>;
}) {
  const [teamId, setTeamId] = useState("");
  const [refs, setRefs] = useState(false);
  const [message, setMessage] = useState("");
  const [note, setNote] = useState<{ error?: string; message?: string }>({});
  const [pending, start] = useTransition();

  const team = teams.find((t) => t.id === teamId);
  // Its team was deleted since: nobody, never everyone
  const gone = !!teamId && !team;
  const to = recipients(people, teamId ? new Set([teamId]) : "all", !teamId && refs ? "all" : new Set());
  const reached = to.filter((p) => reachable.includes(p)).length;

  function submit() {
    if (!confirm(`Send this to ${team ? team.name : "everyone"} (${count(reached, "person", "people")})?`)) return;
    setNote({});
    start(async () => {
      try {
        const r = await send({ teamId: teamId || null, refs, message });
        setNote(r);
        if (!r.error) setMessage(""); // so a second tap can't send it twice
      } catch {
        setNote({ error: "No answer, so it may or may not have gone out. Check Activity before sending it again." });
      }
    });
  }

  return (
    <Card>
      <Field label="To">
        <Select
          value={teamId}
          disabled={pending}
          onChange={(e) => {
            setTeamId(e.target.value);
            setNote({});
          }}
        >
          {gone && <option value={teamId}>That team is gone. Pick again.</option>}
          <option value="">Everyone in the season</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </Field>
      {!teamId && people.officials.length > 0 && (
        <Checkbox
          label={`Also the refs (${people.officials.length})`}
          checked={refs}
          disabled={pending}
          onChange={(e) => setRefs(e.target.checked)}
        />
      )}
      <Field label="Message">
        <textarea
          rows={5}
          maxLength={MESSAGE_MAX}
          value={message}
          disabled={pending}
          onChange={(e) => {
            setMessage(e.target.value);
            setNote({});
          }}
          className={`${inputClass} w-full`}
        />
      </Field>
      <p className="text-xs text-neutral-500">Replies don&apos;t come back to you, so say how to reach you if you want answers.</p>
      {message.trim() && (
        <MessagePreview {...{ league, by, to, reachable }} message={message.trim()} subject={messageSubject(team?.name)} link={null} />
      )}
      {note.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {note.error}
        </p>
      )}
      {note.message && (
        <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
          ✓ {note.message}
        </p>
      )}
      <button
        type="button"
        disabled={pending || !message.trim() || !reached}
        onClick={submit}
        className="w-full rounded-lg bg-emerald-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-40 sm:w-auto"
      >
        {pending ? "Sending…" : `Send to ${count(reached, "person", "people")}`}
      </button>
    </Card>
  );
}
