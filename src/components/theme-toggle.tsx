"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Theme = "system" | "light" | "dark";
const OPTIONS: { value: Theme; label: string; icon: string }[] = [
  { value: "system", label: "Use device setting", icon: "🖥" },
  { value: "light", label: "Light mode", icon: "☀" },
  { value: "dark", label: "Dark mode", icon: "🌙" },
];

function apply(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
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
 * Light / dark / device setting. Starts on the device setting. The choice is
 * kept in this browser, and for logged-in people in their account too, so it
 * follows them to other devices.
 */
export function ThemeToggle() {
  // Filled in after mount (the server can't know the choice)
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    let mine = stored();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only setting after mount
    setTheme(mine);
    // Logged in: the account's saved choice wins (e.g. set on another device). Read from the session this browser
    // already has, not a call to Supabase on every page load: in RecDraft's stress test a dozen captains arriving at
    // once made the sign-in service the bottleneck. A choice made on another device shows at the next token refresh.
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      const saved = data.session?.user.user_metadata?.theme as Theme | undefined;
      if (saved && saved !== mine && OPTIONS.some((o) => o.value === saved)) {
        mine = saved;
        try {
          localStorage.setItem("theme", saved);
        } catch {}
        apply(saved);
        setTheme(saved);
      }
    });
    // Device setting changes (e.g. sunset) while on "system"
    const media = matchMedia("(prefers-color-scheme: dark)");
    const follow = () => stored() === "system" && apply("system");
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);

  function choose(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem("theme", next);
    } catch {}
    apply(next);
    // Save to the account if logged in (ignored for visitors)
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.auth.updateUser({ data: { theme: next } });
    });
  }

  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          aria-label={o.label}
          title={o.label}
          onClick={() => choose(o.value)}
          className={`rounded-full px-2.5 py-1 text-sm leading-none ${
            theme === o.value ? "bg-neutral-200 dark:bg-neutral-700" : "opacity-60 hover:opacity-100"
          }`}
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}
