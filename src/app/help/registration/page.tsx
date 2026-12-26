import { CopyButton } from "@/components/copy-button";
import { Page } from "@/components/ui";
import { readForm } from "@/lib/form-text";
import { agentMarkdown, INTRO, SECTIONS } from "@/lib/registration-guide";
import { pageMeta } from "@/lib/seo";
import { CodeBox, GuideSections, guideLabel } from "../guide";
import { FormPreview } from "./form-preview";
import { Account, Approve, Countdown, Early, Receipt, Request, Sign, Signups, States, Templates, Waivers } from "./mocks";

export const metadata = {
  title: "Registration forms (coming soon)",
  ...pageMeta("/help/registration", "Coming soon: team sign-ups with payment, a waitlist and early links, on your RecGames site."),
  // Not for search results until it's real
  robots: { index: false },
};

const MOCKS = {
  states: States,
  signups: Signups,
  receipt: Receipt,
  approve: Approve,
  request: Request,
  early: Early,
  account: Account,
  countdown: Countdown,
  templates: Templates,
  sign: Sign,
  waivers: Waivers,
};

/** What registration forms will be, with examples to try. Nothing here works yet (Mike, Dec 26). */
export default function RegistrationHelp() {
  return (
    <Page
      title="Registration forms"
      back={{ href: "/help", label: "Help" }}
      actions={<CopyButton text={agentMarkdown()}>Copy Markdown for AI</CopyButton>}
    >
      <div className="rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
        <p className="text-xl font-bold">Coming soon</p>
        <p className="mt-1 text-sm">
          You can&apos;t make a registration form on RecGames yet. This page shows what we&apos;re planning, and it may change. The examples
          are here to try, and send nothing.
        </p>
      </div>
      <p className="text-neutral-600 dark:text-neutral-400">{INTRO}</p>
      <p className="rounded-xl border border-emerald-600/40 bg-emerald-50 p-4 text-sm dark:bg-emerald-950/40">
        <strong>Want a head start?</strong> Choose <strong>Copy Markdown for AI</strong>, paste it into an AI chat like Claude or ChatGPT,
        and describe your sign-up. It writes the form&apos;s text, ready for when this opens.
      </p>
      <GuideSections
        sections={SECTIONS}
        block={(b) => {
          if ("mock" in b) {
            const Mock = MOCKS[b.mock];
            return (
              <figure className="space-y-2">
                <figcaption className={guideLabel}>Mockup</figcaption>
                <Mock />
              </figure>
            );
          }
          return (
            <div className="space-y-3">
              {!b.leagues && <CodeBox kind="What you write" code={b.form} wrap />}
              <p className={guideLabel}>{b.leagues ? "What a team sees (example)" : "The form it makes (example)"}</p>
              <FormPreview form={readForm(b.form)} leagues={b.leagues} />
            </div>
          );
        }}
      />
    </Page>
  );
}
