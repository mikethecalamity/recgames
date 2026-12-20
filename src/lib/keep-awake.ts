"use client";

import { useEffect } from "react";

/**
 * Keeps the screen from dimming or sleeping while `active` (Screen Wake Lock). The browser drops the
 * lock when the tab is hidden, so it's taken again when the tab comes back.
 */
export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const take = async () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (stopped) void lock.release();
      } catch {
        // Not allowed right now (e.g. battery saver): nothing to do
      }
    };
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, [active]);
}

let video: HTMLVideoElement | null = null;

/**
 * For browsers without Screen Wake Lock (many TV browsers): a tiny silent video playing on a loop keeps
 * the screen on. Must start from a tap or click.
 */
export function startAwakeVideo() {
  if ("wakeLock" in navigator) return;
  if (!video) {
    video = document.createElement("video");
    video.src = "/keep-awake.mp4";
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute("aria-hidden", "true");
    Object.assign(video.style, {
      position: "fixed",
      width: "1px",
      height: "1px",
      opacity: "0.01",
      pointerEvents: "none",
      bottom: "0",
      left: "0",
    });
    document.body.appendChild(video);
  }
  void video.play().catch(() => {});
}

export function stopAwakeVideo() {
  video?.pause();
}
