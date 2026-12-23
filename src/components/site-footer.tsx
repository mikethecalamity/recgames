import Link from "next/link";
import { Suspense } from "react";
import { getSignedIn } from "@/lib/auth";
import { isListedSiteAdmin } from "@/lib/site-admin";
import { ThemeToggle } from "./theme-toggle";
import { Beta } from "./beta";
import { Wordmark } from "./wordmark";

/** Only for site admins (reads the session, so it streams in after the page). */
async function SiteAdminLink() {
  if (!(await isListedSiteAdmin(await getSignedIn()))) return null;
  return (
    <Link href="/system" className="font-medium text-violet-700 hover:underline dark:text-violet-400">
      Site admin
    </Link>
  );
}

function LoginLink() {
  return (
    <Link href="/admin" className="hover:underline">
      Login
    </Link>
  );
}

/** Login, or Account once signed in (reads the session, so it streams in after the page). */
async function AccountLink() {
  if (!(await getSignedIn())) return <LoginLink />;
  return (
    <Link href="/account" className="hover:underline">
      Account
    </Link>
  );
}

/** Small links at the bottom of every page. */
export function SiteFooter() {
  return (
    <footer className="mt-auto full:hidden border-t border-neutral-200 px-4 py-6 text-sm text-neutral-500 dark:border-neutral-800">
      <nav className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-2" aria-label="Site">
        <Link href="/" className="font-semibold text-neutral-700 hover:underline dark:text-neutral-300">
          <Wordmark />
          <Beta className="text-[0.85em] font-normal" />
        </Link>
        <Link href="/help" className="hover:underline">
          Help
        </Link>
        <Link href="/contact" className="hover:underline">
          Contact
        </Link>
        <Link href="/terms" className="hover:underline">
          Terms
        </Link>
        <Link href="/privacy" className="hover:underline">
          Privacy
        </Link>
        <Suspense fallback={<LoginLink />}>
          <AccountLink />
        </Suspense>
        <Suspense fallback={null}>
          <SiteAdminLink />
        </Suspense>
      </nav>
      <div className="mt-3 flex justify-center">
        <ThemeToggle />
      </div>
      <p className="mt-3 text-center text-xs text-neutral-400">
        By using RecGames you agree to the{" "}
        <Link href="/terms" className="underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="underline">
          Privacy Policy
        </Link>
        .
      </p>
    </footer>
  );
}
