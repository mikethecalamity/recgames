import { NextResponse, type NextRequest } from "next/server";
import { claimInvites } from "@/lib/invites";
import { safeNext } from "@/lib/redirect";
import { siteOrigin } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

/**
 * Where Supabase email links land (sign-up confirmation, magic links). Swaps the one-time code for a login session, then continues on.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  // The address the visitor used (not 0.0.0.0 when the dev server listens on every network)
  const origin = await siteOrigin();
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"), origin);

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      await claimInvites(data.user);
      return NextResponse.redirect(new URL(next, origin));
    }
  }
  return NextResponse.redirect(new URL("/admin/login?error=link", origin));
}
