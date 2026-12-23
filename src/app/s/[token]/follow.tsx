"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

const EVERY = 15_000;
const GAP = 2_000;

/**
 * Keeps a ref's playoff night fresh: another ref's saved score fills in the next game's teams here too. It listens for the
 * database's "changed" message (PERFORMANCE.md), and looks every 15 seconds in case one is missed. Scores being typed stay.
 */
export function Follow({ eventId }: { eventId: string }) {
  const router = useRouter();
  useEffect(() => {
    let soon: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const reload = () => {
      soon = undefined;
      last = Date.now();
      if (document.visibilityState === "visible") router.refresh();
    };
    // One save sends several messages, and anyone can send to a public topic: at most one reload per GAP. The random part
    // keeps every ref's page from asking at once
    const changed = () => {
      soon ??= setTimeout(reload, Math.max(300 + Math.random() * 500, last + GAP - Date.now()));
    };
    const supabase = createClient();
    const channel = supabase.channel(`event:${eventId}`).on("broadcast", { event: "changed" }, changed).subscribe();
    const timer = setInterval(reload, EVERY);
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("online", reload);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("online", reload);
      void supabase.removeChannel(channel);
    };
  }, [eventId, router]);
  return null;
}
