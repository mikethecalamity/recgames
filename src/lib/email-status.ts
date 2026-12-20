import "server-only";
import { EMAIL_DOMAIN } from "./email";

/**
 * Whether the app can send league emails (scorecard links, admin alerts) through Resend: the key is set and works, and the sending domain is
 * verified when the key is allowed to check. Login and password emails go through
 * Supabase's own email settings, which aren't checked here.
 */
export interface EmailStatus {
  ready: boolean;
  reason: string;
}

let cached: { status: EmailStatus; until: number } | null = null;

export async function emailStatus(): Promise<EmailStatus> {
  if (cached && cached.until > Date.now()) return cached.status;
  const status = await checkResend();
  cached = { status, until: Date.now() + (status.ready ? 30 : 5) * 60_000 };
  return status;
}

/** Asks Resend again right away (Site admin's "Test connection"). */
export async function recheckEmail(): Promise<EmailStatus> {
  cached = null;
  return emailStatus();
}

async function checkResend(): Promise<EmailStatus> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) return { ready: false, reason: "Email isn't set up (RESEND_API_KEY is missing)." };
  try {
    const res = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as {
      name?: string;
      data?: { name: string; status: string }[];
    };
    if (res.ok) {
      const domain = body.data?.find((d) => d.name === EMAIL_DOMAIN);
      if (!domain) return { ready: false, reason: `${EMAIL_DOMAIN} isn't set up in Resend.` };
      return domain.status === "verified"
        ? { ready: true, reason: "Resend connected and the sending domain is verified." }
        : { ready: false, reason: `${EMAIL_DOMAIN} isn't verified in Resend (it says "${domain.status}").` };
    }
    // A sending-only key can't list domains, which means the key itself is valid
    if (res.status === 401 && body.name === "restricted_api_key") return { ready: true, reason: "Resend connected (sending-only key)." };
    if (body.name === "suspended_api_key") return { ready: false, reason: "Resend suspended the API key." };
    if (body.name === "restricted_api_key") return { ready: false, reason: "The Resend API key isn't active." };
    if (res.status === 400 || res.status === 401) return { ready: false, reason: "Resend rejected the API key." };
    return { ready: false, reason: `Couldn't reach Resend (error ${res.status}).` };
  } catch {
    return { ready: false, reason: "Couldn't reach Resend." };
  }
}
