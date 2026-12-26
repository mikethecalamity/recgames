import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { timedFetch } from "@/lib/supabase/timed-fetch";

/**
 * Keeps the Supabase login session fresh on every request so Server Components
 * always see a valid user. Authorization itself happens in src/lib/auth.ts.
 *
 * It runs on every page view, so it does as little as it can (PERFORMANCE.md, "CPU time"): nothing for someone who isn't signed in.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) return response;

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { fetch: timedFetch(8_000) },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Refreshes the session token if it has expired. The token is checked locally (signing keys), so this
  // only reaches Supabase when a refresh is due, not on every page load and live update.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: [
    {
      // The scorecard timer and calendar feeds have no session
      source:
        "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|api/version|api/scorecards|api/calendar|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|vtt)$).*)",
      // Not for a page loaded ahead of time: nothing there reads the session (createClient waits for a real request), and
      // opening it for real refreshes the session
      missing: [{ type: "header", key: "next-router-prefetch" }],
    },
  ],
};
