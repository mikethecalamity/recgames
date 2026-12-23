"use server";

import { refresh } from "next/cache";
import { createLink, decideDispute, emailLink, saveScoreAsAdmin, turnOffLink, markExhibition, type LinkFor } from "@/lib/scores";

// The season's Scores page. Each function in src/lib/scores.ts checks requireLeagueAdmin and that the game, dispute,
// player or link belongs to that league.

export async function saveGameScore(leagueId: string, matchId: string, score: unknown) {
  const r = await saveScoreAsAdmin(leagueId, matchId, score);
  // Only a playoff game changes anything else on the page (who plays next)
  if ("status" in r && r.moved) refresh();
  return r;
}

export async function setExhibition(leagueId: string, matchId: string, on: boolean) {
  const r = await markExhibition(leagueId, matchId, on);
  if (!r.error) refresh();
  return r;
}

export async function decideScoreDispute(leagueId: string, disputeId: string, approve: boolean) {
  const r = await decideDispute(leagueId, disputeId, approve);
  if (!r.error) refresh();
  return r;
}

export async function getScoreLink(leagueId: string, seasonId: string, who: LinkFor, night?: string) {
  return createLink(leagueId, seasonId, who, night);
}

export async function sendScoreLink(leagueId: string, seasonId: string, who: LinkFor, night?: string) {
  return emailLink(leagueId, seasonId, who, night);
}

export async function turnOffScoreLink(leagueId: string, linkId: string) {
  const r = await turnOffLink(leagueId, linkId);
  if (!r.error) refresh();
  return r;
}
