import "server-only";
import { headers } from "next/headers";

/** This site's address as the visitor sees it, e.g. http://localhost:3000 or https://recgames.app */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.|192\.168\.|10\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/** What an admin is told when nothing can be emailed or texted. */
export const NO_SITE_URL = "Nothing was sent: this site's address (SITE_URL) isn't set up.";

/**
 * Address for links in anything sent out (emails, texts, sign-in links): SITE_URL only, because the request's own host
 * can be forged. In development the request's host is used. Null = don't send.
 */
export async function outboundOrigin(): Promise<string | null> {
  const configured = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? null : siteOrigin();
}

/**
 * Address for a link shown to the admin to copy. SITE_URL when set (e.g. your computer's network address while
 * testing, https://recgames.app once live), otherwise the address the admin is using. Never for anything sent out.
 */
export async function linkOrigin(): Promise<string> {
  const configured = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  return configured || siteOrigin();
}
