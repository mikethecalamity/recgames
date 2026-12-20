import Link from "next/link";
import { Suspense } from "react";
import { getSignedIn } from "@/lib/auth";
import { ThemeToggle } from "./theme-toggle";
import { Beta } from "./beta";
import { Wordmark } from "./wordmark";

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
        <a href="https://recdraft.app" className="hover:underline">
          RecDraft
        </a>
        <Suspense fallback={<LoginLink />}>
          <AccountLink />
        </Suspense>
      </nav>
      <div className="mt-3 flex justify-center">
        <ThemeToggle />
      </div>
    </footer>
  );
}
