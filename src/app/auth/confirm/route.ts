import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { claimInvites } from "@/lib/invites";
import { safeNext } from "@/lib/redirect";
import { siteOrigin } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["email", "magiclink", "signup", "invite", "recovery", "email_change"];

/**
 * Where email links land (sign-up confirmation, magic links, admin invites). Works on any device or browser, unlike code-based links.
 * Email templates link here as:
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  // The address the visitor used (not 0.0.0.0 when the dev server listens on every network)
  const origin = await siteOrigin();
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNext(searchParams.get("next"), origin);

  // Only a link someone opened: a picture on an organization's page could otherwise sign its visitors into another account
  const opened = (request.headers.get("sec-fetch-dest") ?? "document") === "document";

  if (opened && tokenHash && type && TYPES.includes(type)) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    if (!error) {
      await claimInvites(data.user);
      // The first of an email change's two confirmations signs nobody in
      const { data: here } = data.session ? { data: null } : await supabase.auth.getUser();
      const to = data.session || here?.user ? next : "/admin/login?confirmed=1";
      return NextResponse.redirect(new URL(to, origin));
    }
  }
  return NextResponse.redirect(new URL("/admin/login?error=link", origin));
}
