"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Field } from "@/components/ui";
import { CONTACT_TOPICS } from "@/lib/contact";
import { sendContactMessage } from "./actions";

const input = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900";

export function ContactForm({ email, leagues, topic, page }: { email: string; leagues: string[]; topic: string; page: string }) {
  const [state, action] = useActionState(sendContactMessage, undefined);
  const [chosen, setChosen] = useState(topic);
  if (state?.message) {
    return (
      <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
        <p className="font-semibold">Message sent</p>
        <p className="text-sm">{state.message}</p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      <Field label="What's it about?">
        <select name="topic" required value={chosen} onChange={(e) => setChosen(e.target.value)} className={input}>
          <option value="" disabled>
            Choose one
          </option>
          {CONTACT_TOPICS.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name">
          <input name="name" autoComplete="name" className={input} />
        </Field>
        <Field label="Your email" hint="We'll reply here.">
          <input name="email" type="email" required defaultValue={email} autoComplete="email" autoCapitalize="none" className={input} />
        </Field>
      </div>
      {(chosen === "problem" || chosen === "league" || chosen === "billing") && (
        <Field label="Which league? (optional)">
          {leagues.length ? (
            <select name="league" defaultValue={leagues.length === 1 ? leagues[0] : ""} className={input}>
              <option value="">Not about a league</option>
              {leagues.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          ) : (
            <input name="league" className={input} />
          )}
        </Field>
      )}
      {chosen === "problem" && (
        <Field label="Where did it happen? (optional)" hint="The page address, or what you were doing.">
          <input name="page" defaultValue={page} className={input} />
        </Field>
      )}
      <Field label="Message">
        <textarea
          name="message"
          required
          rows={6}
          maxLength={5000}
          placeholder={chosen === "problem" ? "What happened, and what did you expect to happen?" : undefined}
          className={input}
        />
      </Field>
      {/* Hidden from people; bots fill it in */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <Send />
    </form>
  );
}

function Send() {
  const { pending } = useFormStatus();
  return (
    <div className="flex justify-end">
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send message"}
      </button>
    </div>
  );
}
