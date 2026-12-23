import Link from "next/link";
import { LegalSection, legalLink as link, SMS_CONSENT_TEXT } from "@/components/legal";
import { Page } from "@/components/ui";
import { pageMeta } from "@/lib/seo";

export const metadata = {
  title: "Text messages",
  ...pageMeta("/sms", "Who RecGames will text, what for, and how to stop the texts."),
};

const box = "rounded-lg border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm dark:border-neutral-800 dark:bg-neutral-900";

/** How people end up getting texts from RecGames (also the opt-in description for carriers). */
export default function SmsPage() {
  return (
    <Page title="Text messages from RecGames">
      <div className="space-y-6 text-neutral-700 dark:text-neutral-300">
        <p>
          RecGames helps recreational sports leagues run their seasons. It will text players, coaches and refs about their games. Texting
          starts once carriers approve it and a league turns it on.
        </p>

        <LegalSection title="Who gets texts, and what for">
          <ul className="list-disc space-y-1 pl-5">
            <li>Players, including captains, and coaches: a scorecard link before their games, and a link to check or correct a score</li>
            <li>Refs: a scorecard link to enter the scores of the games they work</li>
            <li>Players and refs, when their league moves or cancels a night: a note saying what changed</li>
            <li>Players and refs: a message their league&apos;s admin writes about the season, like a venue change</li>
            <li>League and organization admins who add their own player and phone number: a note when a score is disputed</li>
          </ul>
          <p>The texts are never marketing.</p>
        </LegalSection>

        <LegalSection title="How you sign up">
          <ol className="list-decimal space-y-1 pl-5">
            <li>You give your league your mobile number and agree to get texts about your games from it through RecGames.</li>
            <li>A league admin adds your number to the organization&apos;s player list in RecGames.</li>
          </ol>
          <p>Agreeing to texts isn&apos;t required to join a league.</p>
          <p>Whoever creates an organization on RecGames checks this box (not checked for them):</p>
          <label className={`flex items-start gap-3 ${box}`}>
            <input type="checkbox" disabled className="mt-1" aria-label="Example acknowledgement checkbox" />
            <span>{SMS_CONSENT_TEXT}</span>
          </label>
        </LegalSection>

        <LegalSection title="What the texts will look like">
          <p className={box}>
            Riverside Rec via RecGames: Sam, your games Tue Jan 5, 2 games from 6:15 PM. Scores: https://www.recgames.app/s/… Reply STOP to
            opt out.
          </p>
          <p className={box}>
            Riverside Rec via RecGames: Games on Tue Jan 12 are cancelled. https://www.recgames.app/riverside/spring Reply STOP to opt out.
          </p>
          <p className={box}>
            Riverside Rec via RecGames: Sam, scores are missing for 2 games on Tue Jan 5. Please enter them: https://www.recgames.app/s/…
            Reply STOP to opt out.
          </p>
          <p>Message frequency varies with how many games you have.</p>
        </LegalSection>

        <LegalSection title="Stopping texts and getting help">
          <ul className="list-disc space-y-1 pl-5">
            <li>Reply STOP to any text to stop getting them. You&apos;ll get one confirmation and nothing after that.</li>
            <li>Reply START to get them again.</li>
            <li>
              Reply HELP for help, or reach us through the{" "}
              <Link href="/contact" className={link}>
                Contact page
              </Link>
              .
            </li>
            <li>Message and data rates may apply. Carriers aren&apos;t liable for delayed or undelivered messages.</li>
          </ul>
        </LegalSection>

        <LegalSection title="Your number">
          <p>
            Your number is used only for your league&apos;s messages. We never sell or share it, or your consent to get texts, for
            anyone&apos;s marketing. See the{" "}
            <Link href="/privacy" className={link}>
              Privacy Policy
            </Link>{" "}
            and{" "}
            <Link href="/terms" className={link}>
              Terms
            </Link>
            .
          </p>
        </LegalSection>
      </div>
    </Page>
  );
}
