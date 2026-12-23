"use client";

import { useEffect } from "react";

// The same things that flash a ring when pressed (globals.css)
const PRESSABLE = ':is(button, summary, a[class*="rounded"], label[class*="cursor-pointer"]):not(:disabled)';

/** A tiny buzz on every button press (Android; iPhones don't allow it on websites). On click, so scrolling past doesn't buzz. */
export function PressBuzz() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(PRESSABLE)) navigator.vibrate?.(15);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
