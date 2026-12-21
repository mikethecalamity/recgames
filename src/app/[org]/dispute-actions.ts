"use server";

import { openDispute } from "@/lib/scores";

/**
 * The public "Not right?" box. No sign-in: openDispute checks the game is on a public, unarchived season, validates
 * everything and applies the per-game and per-visitor limits.
 */
export async function reportScore(input: { matchId: string; score: unknown; name: string; note: string; website: string }) {
  // Bots fill in the hidden field; act like it worked
  if (input.website) return { ok: true as const };
  return openDispute({ matchId: String(input.matchId), score: input.score, name: input.name, note: input.note });
}
