"use client";

import { createBrowserClient } from "@supabase/ssr";

/** Supabase in the browser (publishable key; row-level security applies). */
export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
}
