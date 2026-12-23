"use server";

import { refresh } from "next/cache";
import { confirmScore, openDispute, saveScoreByLink, type SaveResult } from "@/lib/scores";

// The personal link page. Each function in src/lib/scores.ts looks the token up and checks the game is one this person
// may act on. The page is refreshed after a refusal too, so it shows what's there now (typed boxes are kept).

export async function saveFromLink(token: string, matchId: string, score: unknown, seen: unknown): Promise<SaveResult> {
  const r = await saveScoreByLink(token, matchId, score, seen);
  refresh();
  return r;
}

export async function confirmFromLink(token: string, matchId: string, seen: unknown): Promise<SaveResult> {
  const r = await confirmScore(token, matchId, seen);
  refresh();
  return r;
}

export async function disputeFromLink(token: string, matchId: string, score: unknown, note: string) {
  // String(): a missing token must not fall through to the public "Not right?" path
  const r = await openDispute({ token: String(token), matchId, score, note });
  refresh();
  return r;
}
