import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";

/**
 * A scrambled form of the visitor's address, for rate limits. Keyed with a server secret, so someone who can read it
 * can't work the address out by trying them all.
 */
export async function senderKey(purpose: "contact" | "dispute"): Promise<string> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Missing SUPABASE_SECRET_KEY");
  return createHmac("sha256", secret).update(`recgames-${purpose}:${ip}`).digest("hex").slice(0, 32);
}
