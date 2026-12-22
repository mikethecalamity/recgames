import { createHash, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { runScorecards } from "@/lib/scorecards";
import { outboundOrigin } from "@/lib/site-url";

export const maxDuration = 60;
/** New sends stop well before that: one already going can take 20 s. */
const SENDING_MS = 35_000;

/**
 * The scheduler's call, every 5 minutes (setup in docs/scores.md): "Authorization: Bearer <SCORECARDS_SECRET>". Anything
 * else gets "not found" and nothing happens. It answers first and sends afterwards.
 */
export async function POST(request: Request) {
  const secret = process.env.SCORECARDS_SECRET;
  const hash = (s: string) => createHash("sha256").update(s).digest();
  const given = request.headers.get("authorization") ?? "";
  if (!secret || secret.length < 32 || !timingSafeEqual(hash(given), hash(`Bearer ${secret}`))) {
    return new Response("Not found", { status: 404 });
  }
  const origin = await outboundOrigin();
  if (!origin) return new Response("SITE_URL isn't set", { status: 503 });
  const stopAt = Date.now() + SENDING_MS;
  after(() => runScorecards(origin, stopAt));
  return new Response(null, { status: 202 });
}
