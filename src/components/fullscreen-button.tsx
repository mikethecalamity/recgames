"use client";

import { useEffect, useState } from "react";
import { startAwakeVideo, stopAwakeVideo, useKeepAwake } from "@/lib/keep-awake";

/** Full screen on and off (for a board on a projector or TV), keeping the screen awake while on. Hidden where the browser can't do it. */
export function FullscreenButton({ className = "" }: { className?: string }) {
  const [able, setAble] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    // Only known in the browser
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAble(!!document.fullscreenEnabled);
    const sync = () => setOn(!!document.fullscreenElement);
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  useKeepAwake(on);
  useFitToScreen(on);
  useEffect(() => {
    if (!on) stopAwakeVideo();
  }, [on]);
  if (!able) return null;
  const label = on ? "Exit full screen" : "Full screen";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        // TV browsers without a wake lock: the click lets a tiny silent video keep the screen on
        if (!on) startAwakeVideo();
        void (on ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
      }}
      className={`items-center justify-center rounded-full border border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800 ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {on ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
      </svg>
    </button>
  );
}

/**
 * In full screen, shrinks the whole page to fit the screen (no scroll bars), and follows it as the board grows
 * or the window changes. Back to normal size on exit.
 */
function useFitToScreen(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    const body = document.body;
    const fit = () => {
      // Measure at full size, then scale down just enough (no paint happens in between)
      body.style.zoom = "1";
      const h = html.scrollHeight;
      const w = html.scrollWidth;
      let z = Math.min(1, window.innerHeight / h, window.innerWidth / w);
      body.style.zoom = String(z);
      // Narrower text can wrap differently once scaled: nudge down until nothing spills over
      for (let i = 0; i < 5 && (html.scrollHeight > window.innerHeight + 1 || html.scrollWidth > window.innerWidth + 1); i++) {
        z *= 0.97;
        body.style.zoom = String(z);
      }
    };
    html.style.overflow = "hidden";
    // Lets the page drop what a TV doesn't need (site footer) and shrink the sponsors, so the board gets the room
    html.dataset.fullscreen = "";
    fit();
    window.addEventListener("resize", fit);
    // The board changes as picks come in (new names, a longer list): fit again now and then
    const timer = setInterval(fit, 2_000);
    return () => {
      window.removeEventListener("resize", fit);
      clearInterval(timer);
      html.style.overflow = "";
      delete html.dataset.fullscreen;
      body.style.zoom = "";
    };
  }, [on]);
}
