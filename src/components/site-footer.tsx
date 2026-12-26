import Link from "next/link";
import { Suspense } from "react";
import { getSignedIn } from "@/lib/auth";
import { isListedSiteAdmin } from "@/lib/site-admin";
import { ThemeToggle } from "./theme-toggle";
import { Beta } from "./beta";
import { Wordmark } from "./wordmark";

/** Nobody is on Vercel's previews: they have no database settings, and this is on every page. */
const signedIn = async () => (process.env.NEXT_PUBLIC_SUPABASE_URL ? getSignedIn() : null);

/** Only for site admins (reads the session, so it streams in after the page). */
async function SiteAdminLink() {
  if (!(await isListedSiteAdmin(await signedIn()))) return null;
  return (
    <Link prefetch={false} href="/system" className="font-medium text-violet-700 hover:underline dark:text-violet-400">
      Site admin
    </Link>
  );
}

function LoginLink() {
  return (
    <Link prefetch={false} href="/admin" className="hover:underline">
      Login
    </Link>
  );
}

/** Login, or Account once signed in (reads the session, so it streams in after the page). */
async function AccountLink() {
  if (!(await signedIn())) return <LoginLink />;
  return (
    <Link prefetch={false} href="/account" className="hover:underline">
      Account
    </Link>
  );
}

/** Small links at the bottom of every page. Not loaded ahead: that was most of the site's requests (PERFORMANCE.md, "CPU time"). */
export function SiteFooter() {
  return (
    <footer className="mt-auto full:hidden border-t border-neutral-200 px-4 py-6 text-sm text-neutral-500 dark:border-neutral-800">
      <nav className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-6 gap-y-2" aria-label="Site">
        <Link prefetch={false} href="/" className="font-semibold text-neutral-700 hover:underline dark:text-neutral-300">
          <Wordmark />
          <Beta className="text-[0.85em] font-normal" />
        </Link>
        <Link prefetch={false} href="/help" className="hover:underline">
          Help
        </Link>
        <Link prefetch={false} href="/contact" className="hover:underline">
          Contact
        </Link>
        <Link prefetch={false} href="/terms" className="hover:underline">
          Terms
        </Link>
        <Link prefetch={false} href="/privacy" className="hover:underline">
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
        <Link prefetch={false} href="/terms" className="underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link prefetch={false} href="/privacy" className="underline">
          Privacy Policy
        </Link>
        .
      </p>
    </footer>
  );
}
