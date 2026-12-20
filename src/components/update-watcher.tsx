"use client";

import { useEffect, useState } from "react";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID;
const EVERY = 2 * 60_000;
export const RELOADING = "recgames:reloading";

/**
 * Notices when a newer RecGames has been deployed while this page is open. An old
 * page can't talk to the new server (buttons fail), so it reloads itself: right
 * away if nothing has been typed on the page, otherwise it asks first so typing
 * isn't lost.
 */
export function UpdateWatcher() {
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    if (MINE === "dev") return;
    let typed = false;
    let stop = false;
    const onInput = () => (typed = true);

    async function check() {
      if (stop) return;
      try {
        const res = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
        const { build } = (await res.json()) as { build?: string };
        if (!build || build === MINE) return;
        // Reload once per new version; if that didn't take, ask instead of looping
        const tried = sessionStorage.getItem("reloaded-for") === build;
        if (!typed && !tried) {
          sessionStorage.setItem("reloaded-for", build);
          window.location.reload();
        } else {
          setOutdated(true);
        }
      } catch {
        // offline or between deploys: try again later
      }
    }

    const onShow = () => document.visibilityState === "visible" && check();
    document.addEventListener("input", onInput, true);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    const timer = setInterval(check, EVERY);
    return () => {
      stop = true;
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
      clearInterval(timer);
    };
  }, []);

  if (!outdated) return null;
  return (
    <div className="fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4">
      <div className="flex items-center gap-3 rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900">
        <span>RecGames was updated. Reload to keep things working.</span>
        <button
          type="button"
          onClick={() => {
            // Long forms (imports) save themselves first and pick up after the reload
            window.dispatchEvent(new Event(RELOADING));
            // Give photo saving (IndexedDB) a moment to finish
            setTimeout(() => window.location.reload(), 400);
          }}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
