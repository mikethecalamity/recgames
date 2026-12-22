import "server-only";
import type { User } from "@supabase/supabase-js";
import { accountName } from "./account-name";
import { leagueSender, noticeEmail, sendEmail } from "./email";
import {
  channelFor,
  clockTime,
  dueNow,
  nextOut,
  nextOutLine,
  scorecards,
  scorecardText,
  shortNight,
  type Channel,
  type Scorecard,
} from "./games/scorecard-send";
import { oneLine } from "./one-line";
import { chunks, everyRow } from "./paged";
import { linkPath, nightLink, seasonContext, sendData, type SeasonContext } from "./scores";
import type { SendResult } from "./send-result";
import { sendText, textingStatus } from "./sms";
import { createAdminClient, createClient } from "./supabase/server";

/**
 * Sending scorecards (docs/scores.md). Who gets what and when is in games/scorecard-send.ts. runScorecards is called
 * by the scheduler's route after it has checked the secret; the rest by admin actions that checked the league admin.
 */

type Db = ReturnType<typeof createAdminClient> | Awaited<ReturnType<typeof createClient>>;
type Contact = { player_id: string; email: string | null; phone: string | null };

function must<T>({ data, error }: { data: unknown; error: { message: string } | null }): T {
  if (error) throw new Error(`Couldn't load: ${error.message}`);
  return data as T;
}

const DAY = 24 * 60 * 60_000;

/** The season's scorecards from yesterday on, with what's needed to send them. */
async function upcoming(db: Db, ctx: SeasonContext) {
  const data = await sendData(db, ctx, new Date(Date.now() - DAY));
  const [org, texting] = await Promise.all([
    db.from("organizations").select("contact_rule").eq("id", ctx.league.org_id).single(),
    textingStatus(),
  ]);
  return {
    data,
    cards: scorecards(ctx.settings, data.games, data),
    rule: must<{ contact_rule: string }>(org).contact_rule,
    textsReady: texting.ready,
  };
}

async function contactsOf(db: Db, playerIds: string[]) {
  const out = new Map<string, Contact>();
  for (const ids of chunks([...new Set(playerIds)])) {
    const rows = must<Contact[]>(await db.from("player_contacts").select("player_id, email, phone").in("player_id", ids));
    for (const r of rows) out.set(r.player_id, r);
  }
  return out;
}

/** "Tue Jan 5, 6:15 PM: 8 captains, 2 with no phone or email" for the season's settings page. */
export async function nextScorecards(eventId: string): Promise<string> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx || ctx.archived) return "Nothing coming up.";
  const { cards, rule, textsReady } = await upcoming(db, ctx);
  const next = nextOut(cards, Date.now());
  const contacts = await contactsOf(
    db,
    next.map((c) => c.playerId),
  );
  const unreachable = new Set(next.filter((c) => !channelFor(contacts.get(c.playerId), textsReady, rule)).map((c) => c.playerId));
  return nextOutLine(next, unreachable.size, ctx.league.timezone, textsReady && rule !== "email");
}

async function send(
  ctx: SeasonContext,
  channel: Channel,
  to: Contact,
  message: { text: string; subject: string; lines: string[]; url: string; key: string },
): Promise<SendResult> {
  if (channel === "text") return sendText(to.phone!, message.text);
  return sendEmail({
    from: leagueSender(ctx.league),
    to: to.email!,
    idempotencyKey: message.key,
    ...noticeEmail({ subject: message.subject, lines: message.lines, link: message.url, linkText: "Open your games" }),
  });
}

/** One run's limits: when to stop starting new sends, and whether the email service said to slow down. */
interface Run {
  stopAt: number;
  emailBusy: boolean;
}

/** Resend takes about two emails a second. */
const EMAIL_GAP_MS = 600;

async function sendOne(
  ctx: SeasonContext,
  origin: string,
  card: Scorecard,
  season: Awaited<ReturnType<typeof upcoming>>,
  names: Names,
  contact: Contact | undefined,
  run: Run,
) {
  const db = createAdminClient();
  const channel = channelFor(contact, season.textsReady, season.rule);
  if (channel === "email" && run.emailBusy) return;
  const { data: claim, error } = await db.rpc("claim_scorecard", {
    p_event: ctx.eventId,
    p_player: card.playerId,
    p_kind: card.kind,
    p_night: card.night,
    p_game: card.game,
  });
  if (error) throw new Error(`Couldn't claim a scorecard: ${error.message}`);
  if (!claim) return;

  let result: SendResult = {};
  try {
    if (!channel) {
      result.error = season.textsReady && season.rule !== "email" ? "No phone or email on file." : "No email on file.";
    } else {
      const who = card.officialId ? { officialId: card.officialId } : { playerId: card.playerId };
      const token = await nightLink(ctx.eventId, who, card.night, card.matchId);
      if (!token) result.error = "Their link for this night was turned off.";
      else {
        const url = `${origin}${linkPath(token)}`;
        const zone = ctx.league.timezone;
        const games = card.gameIds.map((id) => season.data.games.find((g) => g.id === id)!);
        const team = (id: string | null) => oneLine(names.teams.get(id!)) || "Team";
        const first = clockTime(games[0].startsAt!, zone);
        const name = names.players.get(card.playerId) ?? "";
        const match = card.matchId ? { home: team(games[0].home), away: team(games[0].away) } : undefined;
        result = await send(ctx, channel, contact!, {
          text: scorecardText({
            name,
            league: ctx.league.name,
            night: card.night,
            first,
            games: games.length,
            ref: card.kind === "ref",
            match,
            url,
          }),
          subject: `Your scorecard for ${shortNight(card.night)}: ${oneLine(ctx.league.name)}`,
          lines: [
            `Hi ${name || "there"},`,
            card.kind === "ref" ? `You're reffing on ${shortNight(card.night)}:` : `Your games on ${shortNight(card.night)}:`,
            ...games.map((g) =>
              [clockTime(g.startsAt!, zone), g.courtId && names.courts.get(g.courtId), `${team(g.home)} vs ${team(g.away)}`]
                .filter(Boolean)
                .join(" · "),
            ),
            "Keep this link to yourself: anyone with it can act as you.",
          ],
          url,
          // The same on every try, so the email service sends it once
          key: `scorecard-${claim}`,
        });
        if (channel === "email") await new Promise((done) => setTimeout(done, EMAIL_GAP_MS));
      }
    }
  } catch (e) {
    // The send functions don't throw, so nothing went
    console.error("Scorecard failed", e);
    result = { error: "Something went wrong." };
  }
  if (result.busy) {
    if (channel === "email") run.emailBusy = true;
    const { error: released } = await db.rpc("release_scorecard", { p_send: claim });
    if (released) console.error("Couldn't release a scorecard", released.message);
    return;
  }
  const { error: saved } = await db
    .from("scorecard_sends")
    .update({
      channel,
      status: result.unknown ? "unknown" : result.error ? "failed" : "sent",
      error: result.error?.slice(0, 300) ?? null,
      sent_at: result.error ? null : new Date(),
    })
    .eq("id", claim as string);
  if (saved) console.error("Couldn't record a scorecard", saved.message);
}

interface Names {
  teams: Map<string, string>;
  courts: Map<string, string>;
  players: Map<string, string>;
}

async function loadNames(db: Db, ctx: SeasonContext, cards: Scorecard[], courtIds: string[]): Promise<Names> {
  const teams = must<{ id: string; name: string }[]>(await db.from("teams").select("id, name").eq("season_id", ctx.seasonId));
  const courts: { id: string; name: string }[] = [];
  for (const ids of chunks([...new Set(courtIds)]))
    courts.push(...must<typeof courts>(await db.from("courts").select("id, name").in("id", ids)));
  const players: { id: string; first_name: string }[] = [];
  for (const ids of chunks([...new Set(cards.map((c) => c.playerId))]))
    players.push(...must<typeof players>(await db.from("players").select("id, first_name").in("id", ids)));
  return {
    teams: new Map(teams.map((t) => [t.id, t.name])),
    courts: new Map(courts.map((c) => [c.id, c.name])),
    players: new Map(players.map((p) => [p.id, oneLine(p.first_name)])),
  };
}

/** The due ones with nothing recorded yet, or a clear failure left to retry. claim_scorecard has the last word. */
async function unsent(db: Db, ctx: SeasonContext, due: Scorecard[]) {
  const key = (player: string, kind: string, night: string, game: string) => [player, kind, night, game].join("|");
  const from = due.map((c) => c.night).sort()[0];
  const rows = await everyRow<{ player_id: string; kind: string; plays_on: string; game: string; status: string; attempts: number }>(
    (a, b) =>
      db
        .from("scorecard_sends")
        .select("player_id, kind, plays_on, game, status, attempts")
        .eq("event_id", ctx.eventId)
        .gte("plays_on", from)
        .order("id")
        .range(a, b),
  );
  const done = new Set(
    rows.filter((r) => r.status !== "failed" || r.attempts >= 3).map((r) => key(r.player_id, r.kind, r.plays_on, r.game)),
  );
  return due.filter((c) => !done.has(key(c.playerId, c.kind, c.night, c.game)));
}

/** One run of the scheduler: sends what's due for every season with sending on, until `stopAt`. */
export async function runScorecards(origin: string, stopAt: number) {
  const db = createAdminClient();
  const { data: events, error } = await db
    .from("events")
    .select("id, seasons!inner(archived_at)")
    .eq("scorecards_auto", true)
    .is("seasons.archived_at", null);
  if (error) return console.error("Scorecards: couldn't load seasons", error.message);
  const run: Run = { stopAt, emailBusy: false };
  for (const { id } of events as { id: string }[]) {
    if (Date.now() >= run.stopAt) return;
    // One season's trouble doesn't stop the others
    try {
      const ctx = await seasonContext(db, id);
      if (!ctx) continue;
      const season = await upcoming(db, ctx);
      let due = dueNow(season.cards, Date.now());
      if (due.length) due = await unsent(db, ctx, due);
      if (!due.length) continue;
      const names = await loadNames(
        db,
        ctx,
        due,
        season.data.games.flatMap((g) => g.courtId ?? []),
      );
      const contacts = await contactsOf(
        db,
        due.map((c) => c.playerId),
      );
      // One at a time, claimed just before it goes, so a run that's out of time leaves the rest for the next one
      for (const card of due) {
        if (Date.now() >= run.stopAt) return;
        await sendOne(ctx, origin, card, season, names, contacts.get(card.playerId), run);
      }
    } catch (e) {
      console.error("Scorecards failed for a season", e);
    }
  }
}

/**
 * A made-up scorecard to the signed-in admin and nobody else: to their account's own email, and by text too only if
 * that account has a verified phone of its own. One a minute, ten a day.
 */
export async function testScorecard(eventId: string, user: User, origin: string): Promise<{ error: string } | { sent: "email" | "both" }> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx) return { error: "That season isn't there." };
  if (!user.email) return { error: "There's no email on your account." };
  const [org, texting] = await Promise.all([
    db.from("organizations").select("contact_rule").eq("id", ctx.league.org_id).single(),
    textingStatus(),
  ]);
  const rule = must<{ contact_rule: string }>(org).contact_rule;
  const { data: allowed, error } = await createAdminClient().rpc("claim_scorecard_test", { p_user: user.id });
  if (error) return { error: "Couldn't send it. Try again." };
  if (!allowed) return { error: "Wait a minute between tests (ten a day at most)." };

  const phone = user.phone && user.phone_confirmed_at ? `+${user.phone.replace(/^\+/, "")}` : null;
  const contact = { player_id: "", phone, email: user.email };
  const night = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.league.timezone }).format(new Date());
  const name = accountName(user)?.first ?? "";
  // Made-up games, so there's no real link to give
  const url = `${origin}/admin`;
  const message = {
    text: `TEST: ${scorecardText({ name, league: ctx.league.name, night, first: "6:15 PM", games: 2, ref: false, url })}`,
    subject: `Test scorecard: ${oneLine(ctx.league.name)}`,
    lines: [
      "This is a test. The games are made up, and a real scorecard carries the person's own link.",
      `Your games on ${shortNight(night)}:`,
      "6:15 PM · Court 1 · Net Ninjas vs Sandy Setters",
      "7:15 PM · Court 2 · Net Ninjas vs Dig Deep",
    ],
    url,
    key: `scorecard-test-${user.id}-${Date.now()}`,
  };
  const texts = !!phone && texting.ready && rule !== "email";
  const sent = await Promise.all([send(ctx, "email", contact, message), ...(texts ? [send(ctx, "text", contact, message)] : [])]);
  const failed = sent.find((r) => r.error);
  return failed ? { error: failed.error! } : { sent: texts ? "both" : "email" };
}
