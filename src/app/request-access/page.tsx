import { ActionForm, SubmitButton } from "@/components/form";
import { pageMeta } from "@/lib/seo";
import { Field, Input, Page } from "@/components/ui";
import { sendContactMessage } from "../contact/actions";

export const metadata = {
  title: "Request access",
  ...pageMeta("/request-access", "Run a rec league? Ask to use RecGames for your league's schedules and scores."),
};

/** Invite-only beta: asks to run a league. Lands in the Site admin inbox to approve. */
export default function RequestAccessPage() {
  return (
    <Page title="Request access" back={{ href: "/", label: "Home" }}>
      <p className="-mt-2 text-neutral-600 dark:text-neutral-300">
        RecGames is invite-only while it&apos;s in beta. Tell us a bit about your league and we&apos;ll email you a link to set it up.
      </p>
      <ActionForm action={sendContactMessage} resetOnSuccess>
        <input type="hidden" name="topic" value="access" />
        {/* Bots fill this in; people never see it */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
        <Field label="Your name">
          <Input name="name" autoComplete="name" required maxLength={100} />
        </Field>
        <Field label="Email" hint="Where we'll send your sign-up link">
          <Input name="email" type="email" autoComplete="email" autoCapitalize="none" required />
        </Field>
        <Field label="League name">
          <Input name="league" required maxLength={200} />
        </Field>
        <Field label="About your league" hint="Sport, roughly how many teams, and when your season starts">
          <textarea
            name="message"
            required
            minLength={5}
            maxLength={5000}
            rows={4}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
          />
        </Field>
        <SubmitButton>Request access</SubmitButton>
      </ActionForm>
    </Page>
  );
}
