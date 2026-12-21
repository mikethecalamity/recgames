import "server-only";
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
import { linkPath, nightLink, seasonContext, sendData, type SeasonContext } from "./scores";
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
  if (!playerIds.length) return new Map<string, Contact>();
  const rows = must<Contact[]>(await db.from("player_contacts").select("player_id, email, phone").in("player_id", playerIds));
  return new Map(rows.map((r) => [r.player_id, r]));
}

/** "Tue Jan 5, 6:15 PM: 8 captains, 2 with no phone or email" for the season's settings page. */
export async function nextScorecards(eventId: string): Promise<string> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx || ctx.archived) return "Nothing coming up.";
  const { cards, rule, textsReady } = await upcoming(db, ctx);
  const next = nextOut(cards, Date.now());
  const contacts = await contactsOf(db, [...new Set(next.map((c) => c.playerId))]);
  const unreachable = new Set(next.filter((c) => !channelFor(contacts.get(c.playerId), textsReady, rule)).map((c) => c.playerId));
  return nextOutLine(next, unreachable.size, ctx.league.timezone, textsReady && rule !== "email");
}

async function send(
  ctx: SeasonContext,
  channel: Channel,
  to: Contact,
  message: { text: string; subject: string; lines: string[]; url: string; key: string },
) {
  if (channel === "text") return sendText(to.phone!, message.text);
  return sendEmail({
    from: leagueSender(ctx.league),
    to: to.email!,
    idempotencyKey: message.key,
    ...noticeEmail({ subject: message.subject, lines: message.lines, link: message.url, linkText: "Open your games" }),
  });
}

async function sendOne(ctx: SeasonContext, origin: string, card: Scorecard, season: Awaited<ReturnType<typeof upcoming>>, names: Names) {
  const db = createAdminClient();
  const { data: claim, error } = await db.rpc("claim_scorecard", {
    p_event: ctx.eventId,
    p_player: card.playerId,
    p_kind: card.kind,
    p_night: card.night,
    p_match: card.matchId,
  });
  if (error) throw new Error(`Couldn't claim a scorecard: ${error.message}`);
  if (!claim) return;

  let channel: Channel | null = null;
  let failed: string | undefined;
  try {
    const contact = (await contactsOf(db, [card.playerId])).get(card.playerId);
    channel = channelFor(contact, season.textsReady, season.rule);
    if (!channel) {
      failed = season.textsReady && season.rule !== "email" ? "No phone or email on file." : "No email on file.";
    } else {
      const who = card.officialId ? { officialId: card.officialId } : { playerId: card.playerId };
      const token = await nightLink(ctx.eventId, who, card.night, card.matchId);
      if (!token) failed = "Their link for this night was turned off.";
      else {
        const url = `${origin}${linkPath(token)}`;
        const zone = ctx.league.timezone;
        const games = card.gameIds.map((id) => season.data.games.find((g) => g.id === id)!);
        const team = (id: string | null) => oneLine(names.teams.get(id!)) || "Team";
        const first = clockTime(games[0].startsAt!, zone);
        const match = card.matchId ? { home: team(games[0].home), away: team(games[0].away) } : undefined;
        const sent = await send(ctx, channel, contact!, {
          text: scorecardText({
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
            `Hi ${names.players.get(card.playerId) || "there"},`,
            card.kind === "ref" ? `You're reffing on ${shortNight(card.night)}:` : `Your games on ${shortNight(card.night)}:`,
            ...games.map((g) =>
              [clockTime(g.startsAt!, zone), g.courtId && names.courts.get(g.courtId), `${team(g.home)} vs ${team(g.away)}`]
                .filter(Boolean)
                .join(" · "),
            ),
            "Keep this link to yourself: anyone with it can act as you.",
          ],
          url,
          key: `scorecard-${claim}`,
        });
        failed = sent.error;
      }
    }
  } catch (e) {
    console.error("Scorecard failed", e);
    failed = "Something went wrong.";
  }
  const { error: saved } = await db
    .from("scorecard_sends")
    .update({ channel, status: failed ? "failed" : "sent", error: failed?.slice(0, 300) ?? null, sent_at: failed ? null : new Date() })
    .eq("id", claim as string);
  if (saved) console.error("Couldn't record a scorecard", saved.message);
}

interface Names {
  teams: Map<string, string>;
  courts: Map<string, string>;
  players: Map<string, string>;
}

async function loadNames(db: Db, ctx: SeasonContext, cards: Scorecard[], courtIds: string[]): Promise<Names> {
  const [teams, courts, players] = await Promise.all([
    db.from("teams").select("id, name").eq("season_id", ctx.seasonId),
    db.from("courts").select("id, name").in("id", courtIds),
    db
      .from("players")
      .select("id, first_name")
      .in("id", [...new Set(cards.map((c) => c.playerId))]),
  ]);
  return {
    teams: new Map(must<{ id: string; name: string }[]>(teams).map((t) => [t.id, t.name])),
    courts: new Map(must<{ id: string; name: string }[]>(courts).map((c) => [c.id, c.name])),
    players: new Map(must<{ id: string; first_name: string }[]>(players).map((p) => [p.id, oneLine(p.first_name)])),
  };
}

/** One run of the scheduler: sends what's due for every season with sending on. */
export async function runScorecards(origin: string) {
  const db = createAdminClient();
  const { data: events, error } = await db
    .from("events")
    .select("id, seasons!inner(archived_at)")
    .eq("scorecards_auto", true)
    .is("seasons.archived_at", null);
  if (error) return console.error("Scorecards: couldn't load seasons", error.message);
  for (const { id } of events as { id: string }[]) {
    // One season's trouble doesn't stop the others
    try {
      const ctx = await seasonContext(db, id);
      if (!ctx) continue;
      const season = await upcoming(db, ctx);
      const due = dueNow(season.cards, Date.now());
      if (!due.length) continue;
      const names = await loadNames(
        db,
        ctx,
        due,
        season.data.games.flatMap((g) => g.courtId ?? []),
      );
      // A few at a time, each claimed just before it goes, so a run cut short leaves the rest for the next one
      for (let i = 0; i < due.length; i += 5) {
        await Promise.all(due.slice(i, i + 5).map((card) => sendOne(ctx, origin, card, season, names)));
      }
    } catch (e) {
      console.error("Scorecards failed for a season", e);
    }
  }
}

/** A made-up scorecard to the signed-in admin, by the same text-or-email rule. */
export async function testScorecard(
  eventId: string,
  user: { id: string; email?: string },
  origin: string,
): Promise<{ error: string } | { sent: Channel }> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx) return { error: "That season isn't there." };
  const [org, mine, texting] = await Promise.all([
    db.from("organizations").select("contact_rule, slug").eq("id", ctx.league.org_id).single(),
    db.from("admin_players").select("player_id").eq("org_id", ctx.league.org_id).eq("user_id", user.id).maybeSingle(),
    textingStatus(),
  ]);
  const me = must<{ player_id: string } | null>(mine);
  const phone = me ? (await contactsOf(db, [me.player_id])).get(me.player_id)?.phone : null;
  const contact = { player_id: "", phone: phone ?? null, email: user.email ?? null };
  const channel = channelFor(contact, texting.ready, must<{ contact_rule: string }>(org).contact_rule);
  if (!channel) return { error: "There's no email on your account." };
  const night = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.league.timezone }).format(new Date());
  // Made-up games, so there's no real link to give: the season's Scores page stands in
  const url = `${origin}/admin`;
  const sent = await send(ctx, channel, contact, {
    text: `TEST: ${scorecardText({ league: ctx.league.name, night, first: "6:15 PM", games: 2, ref: false, url })}`,
    subject: `Test scorecard: ${oneLine(ctx.league.name)}`,
    lines: [
      "This is a test. The games are made up, and a real scorecard carries the person's own link.",
      `Your games on ${shortNight(night)}:`,
      "6:15 PM · Court 1 · Net Ninjas vs Sandy Setters",
      "7:15 PM · Court 2 · Net Ninjas vs Dig Deep",
    ],
    url,
    key: `scorecard-test-${user.id}-${Date.now()}`,
  });
  return sent.error ? { error: sent.error } : { sent: channel };
}
