import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { supabasePublishableKey, supabaseUrl } from "./env";
import { SUPABASE_TIMEOUT_MS, timedFetch } from "./timed-fetch";

/**
 * Supabase client acting as the signed-in user (or anonymous). Row-level security
 * applies, so this is the default for reads and for admin edits of plain data.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // Everything this client does is request-time IO (it also checks the session
  // token's expiry against the clock), so keep it out of prerendering.
  await io();
  return createServerClient(supabaseUrl(), supabasePublishableKey(), {
    global: { fetch: timedFetch(SUPABASE_TIMEOUT_MS) },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * Supabase as an anonymous visitor, without reading the request (row-level security applies). For
 * pages shared by everyone who isn't signed in, which are built once and cached.
 */
export function createPublicClient() {
  return createSupabaseClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timedFetch(SUPABASE_TIMEOUT_MS) },
  });
}

/**
 * Supabase client with the secret key: bypasses row-level security. Only for
 * server actions that have already checked permissions and validated the change
 * with src/lib (e.g. creating a league, saving a schedule).
 */
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Missing SUPABASE_SECRET_KEY in .env.local");
  return createSupabaseClient(supabaseUrl(), secret, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timedFetch(SUPABASE_TIMEOUT_MS) },
  });
}
