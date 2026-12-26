"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Theme = "system" | "light" | "dark";
const OPTIONS = [
  {
    value: "light",
    label: "Light mode",
    icon: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
  },
  { value: "dark", label: "Dark mode", icon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /> },
] as const;

/** The account's saved choice. Vercel's previews have no database settings, so nothing is saved there. */
const account = () => (process.env.NEXT_PUBLIC_SUPABASE_URL ? createClient() : null);

/** Puts it on the page and says which one that is */
function apply(theme: Theme): "light" | "dark" {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  return dark ? "dark" : "light";
}

function stored(): Theme {
  try {
    const t = localStorage.getItem("theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

/**
 * Light or dark. Follows the device's setting until one is picked. The choice is
 * kept in this browser, and for logged-in people in their account too, so it
 * follows them to other devices.
 */
export function ThemeToggle() {
  // Filled in after mount (the server can't know the choice)
  const [showing, setShowing] = useState<"light" | "dark" | null>(null);
  // Picked on this page: the account's older choice, arriving late, doesn't undo it
  const picked = useRef(false);

  useEffect(() => {
    let mine = stored();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only setting after mount
    setShowing(apply(mine));
    // Logged in: the account's saved choice wins (e.g. set on another device). Read from the session this browser
    // already has, not a call to Supabase on every page load: in RecDraft's stress test a dozen captains arriving at
    // once made the sign-in service the bottleneck. A choice made on another device shows at the next token refresh.
    const supabase = account();
    supabase?.auth.getSession().then(({ data }) => {
      const saved: unknown = data.session?.user.user_metadata?.theme;
      if (!picked.current && saved !== mine && (saved === "system" || saved === "light" || saved === "dark")) {
        mine = saved;
        try {
          localStorage.setItem("theme", saved);
        } catch {}
        setShowing(apply(saved));
      }
    });
    // Device setting changes (e.g. sunset) while nothing is picked
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => {
      if (stored() === "system") setShowing(apply("system"));
    };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);

  function choose(next: Theme) {
    picked.current = true;
    try {
      localStorage.setItem("theme", next);
    } catch {}
    setShowing(apply(next));
    // Save to the account if logged in (ignored for visitors)
    const supabase = account();
    supabase?.auth.getSession().then(({ data }) => {
      if (data.session) supabase.auth.updateUser({ data: { theme: next } });
    });
  }

  return (
    <div role="group" aria-label="Theme" className="inline-flex rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={showing === o.value}
          aria-label={o.label}
          title={o.label}
          onClick={() => choose(o.value)}
          // The ::before makes it 44px tall to a finger without looking bigger
          className={`relative rounded-full px-3.5 py-1.5 before:absolute before:inset-x-0 before:-inset-y-2 ${
            showing === o.value ? "bg-neutral-200 dark:bg-neutral-700" : "opacity-60 hover:opacity-100"
          }`}
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {o.icon}
          </svg>
        </button>
      ))}
    </div>
  );
}
