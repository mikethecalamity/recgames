"use client";

import { useState, useTransition } from "react";
import { sendSiteAdminCode, verifySiteAdminCode } from "./actions";

type Option = { channel: "email"; label: string };

/** Pick where to get a code, then type it in. */
export function CodeForm({ options, textHint }: { options: Option[]; textHint: string | null }) {
  const [sentTo, setSentTo] = useState<Option | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = (o: Option) =>
    start(async () => {
      setError(null);
      const r = await sendSiteAdminCode(o.channel);
      if (r.error) setError(r.error);
      else {
        setSentTo(o);
        setCode("");
      }
    });

  if (!sentTo) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-neutral-500">Where should we send your code?</p>
        {options.map((o) => (
          <button
            key={o.channel}
            type="button"
            disabled={pending}
            onClick={() => send(o)}
            className="flex w-full items-center justify-between rounded-xl border border-neutral-300 px-4 py-3 text-left hover:border-emerald-500 disabled:opacity-50 dark:border-neutral-700"
          >
            <span>{o.label}</span>
            <span aria-hidden className="text-neutral-400">
              ›
            </span>
          </button>
        ))}
        {textHint && <p className="text-xs text-neutral-500">{textHint}</p>}
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const r = await verifySiteAdminCode(code);
          if (r?.error) setError(r.error);
        });
      }}
    >
      <p className="text-sm text-neutral-500">
        We sent a 6-digit code to {sentTo.label.replace(/^Email me: /, "")}. It works for 10 minutes.
      </p>
      <input
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
          setError(null);
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={7}
        placeholder="123456"
        aria-label="Code"
        autoFocus
        className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-center text-2xl tracking-[0.4em] dark:border-neutral-700 dark:bg-neutral-900"
      />
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={pending || code.replace(/\D/g, "").length !== 6}
        className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
      >
        {pending ? "Checking…" : "Continue"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => send(sentTo)}
        className="text-sm text-emerald-700 hover:underline dark:text-emerald-400"
      >
        Send a new code
      </button>
    </form>
  );
}
