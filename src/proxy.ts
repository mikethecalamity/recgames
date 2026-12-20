import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { timedFetch } from "@/lib/supabase/timed-fetch";

/**
 * Keeps the Supabase login session fresh on every request so Server Components
 * always see a valid user. Authorization itself happens in src/lib/auth.ts.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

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
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/version|api/board-version|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|vtt)$).*)"],
};
