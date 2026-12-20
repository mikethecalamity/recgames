import "server-only";
import { headers } from "next/headers";

/** This site's address as the visitor sees it, e.g. http://localhost:3000 or https://recgames.app */
export async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.|192\.168\.|10\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Address for links that get opened on other devices (scorecard links in emails and
 * texts). SITE_URL when set (e.g. your computer's network address while testing,
 * https://recgames.app once live), otherwise the address the admin is using.
 */
export async function linkOrigin(): Promise<string> {
  const configured = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  return configured || siteOrigin();
}
