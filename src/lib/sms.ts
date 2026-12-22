import "server-only";
import { MAYBE_SENT, type SendResult } from "./send-result";

/**
 * Text messages through Twilio (a registered A2P 10DLC campaign on a Messaging
 * Service). Texting turns itself on once Twilio says the campaign is approved, and
 * stays off (with the reason) until then or if the settings are missing or wrong.
 *
 * Settings (server only): TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_MESSAGING_SERVICE_SID
 */

export interface TextingStatus {
  ready: boolean;
  /** Why not, in plain words (or what's ready) */
  reason: string;
}

const settings = () => {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID?.trim();
  return sid && token && service ? { sid, token, service } : null;
};

const auth = (s: { sid: string; token: string }) => `Basic ${Buffer.from(`${s.sid}:${s.token}`).toString("base64")}`;

// Checked at most every few minutes per server (approval only changes once)
let cached: { status: TextingStatus; until: number } | null = null;

/** Whether texts can be sent right now: settings present, login works, campaign approved. */
export async function textingStatus(): Promise<TextingStatus> {
  if (cached && cached.until > Date.now()) return cached.status;
  const status = await checkTwilio();
  cached = { status, until: Date.now() + (status.ready ? 30 : 5) * 60_000 };
  return status;
}

/** Asks Twilio again right away (Site admin's "Test connection"). */
export async function recheckTexting(): Promise<TextingStatus> {
  cached = null;
  return textingStatus();
}

async function checkTwilio(): Promise<TextingStatus> {
  const s = settings();
  if (!s) return { ready: false, reason: "Twilio isn't set up (its settings are missing)." };
  try {
    const res = await fetch(`https://messaging.twilio.com/v1/Services/${encodeURIComponent(s.service)}/Compliance/Usa2p`, {
      headers: { Authorization: auth(s) },
      cache: "no-store",
    });
    if (res.status === 401) return { ready: false, reason: "Twilio rejected the account SID or auth token." };
    if (res.status === 404) return { ready: false, reason: "Twilio doesn't know that messaging service (check the MG… ID)." };
    if (!res.ok) return { ready: false, reason: `Couldn't reach Twilio (error ${res.status}).` };
    const body = (await res.json()) as Record<string, unknown>;
    // The list is under "compliance"; read any array to be safe
    const campaigns = (Object.values(body).find(Array.isArray) ?? []) as { campaign_status?: string }[];
    const statuses = campaigns.map((c) => c.campaign_status ?? "");
    if (statuses.includes("VERIFIED")) return { ready: true, reason: "Twilio campaign approved: texting is on." };
    if (!statuses.length) return { ready: false, reason: "No texting campaign is registered on the messaging service yet." };
    if (statuses.includes("FAILED"))
      return { ready: false, reason: "Twilio rejected the texting campaign. Check the Twilio console for why." };
    return { ready: false, reason: "Waiting for Twilio to approve the texting campaign." };
  } catch {
    return { ready: false, reason: "Couldn't reach Twilio." };
  }
}

/** US numbers to +1XXXXXXXXXX; anything already starting with + is kept. Null if it isn't a usable number. */
export function toE164(phone: string): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/** Sends one text. Returns a plain-words error, or nothing when Twilio accepted it. */
export async function sendText(to: string, body: string): Promise<SendResult> {
  const s = settings();
  if (!s) return { error: "Texting isn't set up." };
  const number = toE164(to);
  if (!number) return { error: "That phone number doesn't look right." };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(s.sid)}/Messages.json`, {
      method: "POST",
      headers: { Authorization: auth(s), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ MessagingServiceSid: s.service, To: number, Body: body }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return {};
    if (res.status >= 500) return { error: `${MAYBE_SENT} (Twilio error ${res.status}).`, unknown: true };
    if (res.status === 429) return { error: "Twilio is busy.", busy: true };
    const err = (await res.json().catch(() => ({}))) as { code?: number; message?: string };
    if (err.code === 21610) return { error: "They replied STOP, so they can't be texted." };
    if (err.code === 21211 || err.code === 21614) return { error: "That isn't a mobile number that can get texts." };
    return { error: err.message ? `Twilio: ${err.message}` : `Couldn't send (error ${res.status}).` };
  } catch {
    return { error: `${MAYBE_SENT}: no answer from Twilio.`, unknown: true };
  }
}
