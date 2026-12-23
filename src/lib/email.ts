import "server-only";
import { chunks } from "./paged";
import { MAYBE_SENT, type SendResult } from "./send-result";

/** Where RecGames's own emails come from (the domain verified in Resend). */
export const EMAIL_DOMAIN = process.env.EMAIL_DOMAIN || "mail.recgames.app";

/** "Sandbar via RecGames <noreply-sandbar@mail.recgames.app>" */
export function leagueSender(league: { name: string; slug: string }): string {
  const name = `${league.name} via RecGames`.replace(/["<>]/g, "");
  return `"${name}" <noreply-${league.slug}@${EMAIL_DOMAIN}>`;
}

/**
 * Sends one email through Resend's API (RESEND_API_KEY, a sending-only key).
 * Login and account emails still go through Supabase; this is for league emails.
 */
export async function sendEmail(email: {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Where replies go, when not the sender */
  replyTo?: string;
  /** Same key within 24 hours = sent once (stops double sends) */
  idempotencyKey?: string;
}): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { error: "Email isn't set up yet (RESEND_API_KEY is missing)" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(email.idempotencyKey ? { "Idempotency-Key": email.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: email.from,
        to: [email.to],
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(email.replyTo ? { reply_to: email.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return {};
    if (res.status === 429) return { error: "Too many emails right now; try again soon", busy: true };
    if (res.status >= 500) return { error: `${MAYBE_SENT} (email error ${res.status}).`, unknown: true };
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    return { error: body?.message ?? `Couldn't send (${res.status})` };
  } catch {
    return { error: `${MAYBE_SENT}: no answer from the email service`, unknown: true };
  }
}

/**
 * One email each to many people, 100 a request (Resend's limit), so a whole season takes seconds. A bad address fails
 * alone. Results are in the order given.
 */
export async function sendEmails(
  emails: { from: string; to: string; subject: string; html: string; text: string }[],
): Promise<SendResult[]> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return emails.map(() => ({ error: "Email isn't set up yet (RESEND_API_KEY is missing)" }));
  const out: SendResult[] = [];
  for (const part of chunks(emails, 100)) {
    // Resend takes about two requests a second
    if (out.length) await new Promise((done) => setTimeout(done, 600));
    const all = (r: SendResult) => part.map(() => r);
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "x-batch-validation": "permissive" },
        body: JSON.stringify(part.map((e) => ({ ...e, to: [e.to] }))),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => null)) as { message?: string; errors?: { index: number; message: string }[] } | null;
      if (res.ok) {
        const bad = new Map(body?.errors?.map((e) => [e.index, e.message]));
        out.push(...part.map((_, i) => (bad.has(i) ? { error: bad.get(i)! } : {})));
      } else if (res.status >= 500) out.push(...all({ error: `${MAYBE_SENT} (email error ${res.status}).`, unknown: true }));
      else out.push(...all({ error: body?.message ?? `Couldn't send (${res.status})` }));
    } catch {
      out.push(...all({ error: `${MAYBE_SENT}: no answer from the email service`, unknown: true }));
    }
  }
  return out;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Tells a site admin about a new Contact / Report a problem / Request access message. */
export function contactAlertEmail(p: {
  topic: string;
  name: string | null;
  email: string;
  league: string | null;
  page: string | null;
  message: string;
  inboxLink: string;
}) {
  const who = p.name ? `${p.name} (${p.email})` : p.email;
  const lines = [["From", who], ["About", p.topic], ...(p.league ? [["League", p.league]] : []), ...(p.page ? [["Page", p.page]] : [])];
  const subject = `RecGames: ${p.topic} from ${p.name || p.email}`.slice(0, 150);
  const text = `${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${p.message}\n\nReply to this email to answer them, or see all messages: ${p.inboxLink}`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#111">
<table style="border-collapse:collapse;margin-bottom:12px">${lines
    .map(([k, v]) => `<tr><td style="color:#666;padding:2px 12px 2px 0">${escape(k)}</td><td>${escape(v)}</td></tr>`)
    .join("")}</table>
<div style="white-space:pre-wrap;border-left:3px solid #10b981;padding:4px 12px;margin:0 0 16px">${escape(p.message)}</div>
<p style="color:#666;font-size:13px">Reply to this email to answer them, or <a href="${escape(p.inboxLink)}">see all messages</a>.</p>
</div>`;
  return { subject, text, html };
}

/** A short league email: a heading, a few lines, and one link (`more`: a second one). Everything is escaped (names and notes are typed by anyone). */
export function noticeEmail(p: {
  subject: string;
  lines: string[];
  link: string | null;
  linkText: string;
  more?: { link: string; linkText: string };
}) {
  const links = [...(p.link ? [{ link: p.link, linkText: p.linkText }] : []), ...(p.more ? [p.more] : [])];
  const text = [...p.lines, ...(links.length ? [""] : []), ...links.map((l) => `${l.linkText}: ${l.link}`)].join("\n");
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:15px;line-height:1.5;color:#111">
${p.lines.map((l) => `<p style="margin:0 0 8px;white-space:pre-wrap">${escape(l)}</p>`).join("")}
${links.map((l) => `<p><a href="${escape(l.link)}" style="color:#059669;font-weight:600">${escape(l.linkText)}</a></p>`).join("\n")}
</div>`;
  return { subject: p.subject.slice(0, 150), text, html };
}
