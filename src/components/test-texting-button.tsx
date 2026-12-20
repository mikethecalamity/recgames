"use client";

import { useState, useTransition } from "react";
import { testConnections } from "@/app/texting-actions";

/** Site admins: check email (Resend) and texting (Twilio) again now. */
export function TestConnectionsButton() {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const { email, texting } = await testConnections();
            setNote(
              `Email: ${email.ready ? "on" : `off (${email.reason})`} · Texting: ${texting.ready ? "on" : `off (${texting.reason})`}`,
            );
          })
        }
        className="rounded-md border border-current px-2 py-0.5 text-xs font-medium hover:bg-white/40 disabled:opacity-50 dark:hover:bg-black/20"
      >
        {pending ? "Testing…" : "Test connection"}
      </button>
      {note && <span className="text-xs">{note}</span>}
    </span>
  );
}
