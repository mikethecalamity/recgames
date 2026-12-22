import Link from "next/link";
import { LEGAL_UPDATED, LegalSection, legalLink as link } from "@/components/legal";
import { Page } from "@/components/ui";
import { pageMeta } from "@/lib/seo";

export const metadata = {
  title: "Privacy Policy",
  ...pageMeta("/privacy", "What RecGames collects, how it's used, and how contact info stays private."),
};

export default function PrivacyPage() {
  return (
    <Page title="Privacy Policy">
      <div className="space-y-6 text-neutral-700 dark:text-neutral-300">
        <p className="text-sm text-neutral-500">Last updated {LEGAL_UPDATED}</p>
        <p>
          This explains what RecGames (&quot;we&quot;, &quot;us&quot;) stores, why, who can see it, how long we keep it, and how to get it
          changed or removed.
        </p>

        <LegalSection title="Who's responsible for what">
          <p>
            The admins of each organization and league decide what goes into it and are responsible for it. We store and process that
            information on their behalf, to run RecGames. For your account, contact messages and how the site itself works, we&apos;re
            responsible.
          </p>
        </LegalSection>

        <LegalSection title="What we store">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="font-medium">Accounts:</span> your email address, your name if you add it, and a password if you set one
              (stored scrambled, never in plain text)
            </li>
            <li>
              <span className="font-medium">Organization and league information</span> that admins add: player and ref names, player photos,
              phone numbers and emails, any extra fields the organization tracks, teams, rosters and captains, venues, schedules, playoff
              brackets, logos and sponsors
            </li>
            <li>
              <span className="font-medium">An activity log</span> of changes admins make and admin sign-ins: who (their email), what and
              when. Only that league&apos;s admins and our staff have access to it
            </li>
            <li>
              <span className="font-medium">Messages</span> you send us through the contact or request-access forms
            </li>
            <li>
              <span className="font-medium">Score disputes:</span> if you say a game&apos;s score isn&apos;t right, the name and note you
              give, the score you say it was, and a scrambled version of your IP address to stop spam. From a personal link we know who you
              are
            </li>
            <li>
              <span className="font-medium">Technical information</span> needed to run and protect the site: login cookies, a scrambled
              version of your IP address saved with contact messages to stop spam, and standard server logs (like IP address, browser and
              time) kept by our providers for security
            </li>
          </ul>
        </LegalSection>

        <LegalSection title="How we use it">
          <ul className="list-disc space-y-1 pl-5">
            <li>To run RecGames: show league pages, let admins do their jobs, and send login links and account emails</li>
            <li>To keep it secure, prevent abuse and fix problems</li>
            <li>To answer your messages and requests</li>
            <li>To meet legal obligations</li>
          </ul>
          <p>
            We don&apos;t sell or rent your information, share it for advertising, or use it to build profiles. We don&apos;t send marketing
            emails. Leagues can show their own sponsors on their pages.
          </p>
        </LegalSection>

        <LegalSection title="Who can see what">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <span className="font-medium">Anyone</span> can see a public season: player names, teams, captains, schedules and playoff
              brackets. Last names are shown as initials unless the organization or league chooses to show them. Private organizations,
              leagues and seasons are only visible to their admins.
            </li>
            <li>
              <span className="font-medium">Captains</span> see contact info on their personal link for their own team and the other
              captains, or for everyone in the season, as the organization or league chooses: phone numbers, emails or both. Players who
              aren&apos;t captains see no one&apos;s.
            </li>
            <li>
              <span className="font-medium">A score dispute</span> (name, note and scores) is seen only by that league&apos;s and
              organization&apos;s admins, who get it by email (or a text), and our staff. It&apos;s never shown publicly. No one sees the
              scrambled address.
            </li>
            <li>
              <span className="font-medium">Personal score links:</span> captains, players and refs may get their own link. Whoever has that
              link can see that person&apos;s games for that night and enter or dispute scores as them, without signing in, so don&apos;t
              share it. An admin can turn it off.
            </li>
            <li>
              <span className="font-medium">Photos, logos and sponsor images</span> are stored at web addresses that anyone who has the
              address can open, even when the season is private.
            </li>
            <li>
              <span className="font-medium">Phone numbers, emails and extra player fields</span> are never public. The organization&apos;s
              admins and its league admins can see them (and our staff, as below); captains see phone numbers and emails as described above,
              and never the extra fields.
            </li>
            <li>
              <span className="font-medium">RecGames staff</span> can see any organization&apos;s information when needed to help or keep
              the site safe. When they open a league that isn&apos;t theirs, it&apos;s logged.
            </li>
            <li>
              <span className="font-medium">If the law requires it</span> (for example a valid court order), or to protect someone&apos;s
              safety, we may share information with authorities.
            </li>
            <li>
              <span className="font-medium">If RecGames is sold or merged,</span> information may move to the new owner, who must follow
              this policy.
            </li>
          </ul>
        </LegalSection>

        <LegalSection title="Text messages">
          <p>
            RecGames will text players, coaches and refs about their games, like a link to their scorecard or to check a score. Those texts
            start once carriers approve them and a league turns them on. See{" "}
            <Link href="/sms" className={link}>
              how text messages work
            </Link>
            .
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>We don&apos;t send marketing texts.</li>
            <li className="font-medium">
              We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.
            </li>
            <li>
              We don&apos;t sell, rent or share phone numbers or text opt-in information with anyone for their own marketing or promotions.
              Text messaging originator opt-in data and consent are never shared with third parties, except the providers that deliver the
              messages for us.
            </li>
            <li>Reply STOP to any text to stop getting them, or HELP for help. Message and data rates may apply.</li>
          </ul>
        </LegalSection>

        <LegalSection title="Services we use">
          <p>
            We use a few providers who process data to run RecGames for us: Supabase (database, logins and photo storage), Resend (sending
            email), Twilio (sending text messages) and our web host (Vercel). Data is stored in the United States. If you use RecGames from
            outside the US, your information is processed there.
          </p>
          <p>
            When an admin types a venue address, Google may get what&apos;s typed, along with technical details like their IP address, to
            suggest matching places. See{" "}
            <a href="https://policies.google.com/privacy" className={link}>
              Google&apos;s Privacy Policy
            </a>
            .
          </p>
        </LegalSection>

        <LegalSection title="Cookies">
          <p>
            We only set cookies needed for logging in, and use your browser&apos;s storage for things like your theme and unfinished
            imports. No advertising or tracking cookies.
          </p>
        </LegalSection>

        <LegalSection title="How long we keep it">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Organization and league information stays as long as the organization keeps it. When an admin deletes a player who was never
              on a team or a ref, they&apos;re removed. For one who was, the name stays in past seasons, and their photo, phone, email and
              extra fields are removed.
            </li>
            <li>Accounts stay until you delete them, or until we close an inactive or rule-breaking account.</li>
            <li>Contact messages are kept as long as needed to deal with them and for our records.</li>
            <li>Activity logs are kept as long as needed to run and protect the site.</li>
            <li>Deleted information can stay in our providers&apos; backups and logs for a limited time before it&apos;s cleared.</li>
          </ul>
        </LegalSection>

        <LegalSection title="Security">
          <p>
            Everything is sent over an encrypted connection, passwords are stored scrambled, and access is limited by role (for example,
            only admins see contact details). No system is perfectly secure, though. If a breach affects your information, we&apos;ll tell
            you as the law requires.
          </p>
        </LegalSection>

        <LegalSection title="Children">
          <p>
            RecGames isn&apos;t meant for children to use on their own. Accounts are for adults. Leagues with players under 18 must have a
            parent or guardian&apos;s permission before adding them. If we learn a child under 13&apos;s information was added without that
            permission,{" "}
            <Link href="/contact?topic=privacy" className={link}>
              tell us
            </Link>{" "}
            and we&apos;ll remove it.
          </p>
        </LegalSection>

        <LegalSection title="Your choices and rights">
          <p>
            You can ask to see, correct, export or delete your information. If you&apos;re in a league, start with its admins: they can edit
            or remove players, photos and contact details. You can also{" "}
            <Link href="/contact?topic=privacy" className={link}>
              send us a privacy request
            </Link>
            , and we&apos;ll help, usually within 30 days. We may need to confirm it&apos;s really you first. Depending on where you live
            (for example California or the EU), you may have more rights under local law, and we&apos;ll honor them. We won&apos;t treat you
            differently for using them.
          </p>
        </LegalSection>

        <LegalSection title="Changes">
          <p>
            If we change how we handle information, we&apos;ll update this page and its date, and tell organization admins about significant
            changes before they take effect.
          </p>
        </LegalSection>
      </div>
    </Page>
  );
}
