"use client";

import { useLayoutEffect, useState, type ReactNode } from "react";

/**
 * Next keeps a page's state when you navigate away and back (it hides the page
 * instead of unmounting it). Wrap a screen in this to start it fresh each visit:
 * when the page is hidden, the children get a new key and remount.
 */
export function ResetOnLeave({ children }: { children: ReactNode }) {
  const [visit, setVisit] = useState(0);
  useLayoutEffect(() => () => setVisit((v) => v + 1), []);
  return <div key={visit}>{children}</div>;
}
