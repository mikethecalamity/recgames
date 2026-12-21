import type { ReactNode } from "react";

/** Shown at the top of the Terms and Privacy pages. */
export const LEGAL_UPDATED = "December 21, 2026";

/** What someone creating an organization confirms about texts sent for it (the checkbox, /terms and /sms all show this). */
export const SMS_CONSENT_TEXT =
  "I understand RecGames will text this organization's players, coaches and refs about their games, and I'll only add phone numbers of people who agreed to get those texts.";

export const legalLink = "text-emerald-700 hover:underline dark:text-emerald-400";

/** Simple headed sections for the Terms, Privacy and texting pages. */
export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
