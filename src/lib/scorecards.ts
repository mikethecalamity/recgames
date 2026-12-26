import "server-only";
import type { User } from "@supabase/supabase-js";
import { accountName } from "./account-name";
import { leagueSender, noticeEmail, sendEmail, sendEmails } from "./email";
import { refFor } from "./games/scorecard";
import {
  channelsFor,
  clockTime,
  dueNow,
  nextOut,
  nextOutLine,
  reminders,
  reminderText,
  scorecards,
  scorecardText,
  shortNight,
  whoLine,
  type Channel,
  type Scorecard,
  type SendBy,
  type SendGame,
} from "./games/scorecard-send";
import { oneLine } from "./one-line";
import { venueLabel } from "./venue-label";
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

/** The season's scorecards and reminders for the last few nights on, with what's needed to send them. */
async function upcoming(db: Db, ctx: SeasonContext) {
  const data = await sendData(db, ctx, new Date(Date.now() - 4 * DAY)); // a reminder can be due two and a half days after
  const [org, texting] = await Promise.all([
    db.from("organizations").select("contact_rule").eq("id", ctx.league.org_id).single(),
    textingStatus(),
  ]);
  return {
    data,
    cards: scorecards(ctx.settings, data.games, data),
    reminders: reminders(ctx.settings, data.games, data, ctx.league.timezone),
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

/**
 * "Tue Jan 5, 6:15 PM: 8 captains, 2 with no phone or email" for the season's settings page, and `now`: the ones due that the
 * next run sends ("by text: 1 ref").
 */
export async function nextScorecards(eventId: string): Promise<{ next: string; now: string | null }> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx || ctx.archived) return { next: "Nothing coming up.", now: null };
  const { cards, rule, textsReady } = await upcoming(db, ctx);
  const by = ctx.settings.channel;
  const next = nextOut(cards, Date.now());
  const due = ctx.auto ? dueNow(cards, Date.now()) : [];
  const contacts = await contactsOf(
    db,
    [...next, ...due].map((c) => c.playerId),
  );
  const unreachable = new Set(
    next.filter((c) => !channelsFor(by, contacts.get(c.playerId), textsReady, rule).length).map((c) => c.playerId),
  );
  const texts = textsReady && rule !== "email";
  // Someone who can't be reached isn't waiting for one
  const jobs = due.flatMap((card): Job[] =>
    channelsFor(by, contacts.get(card.playerId), textsReady, rule).map((channel) => ({ card, channel })),
  );
  const waiting = jobs.length ? [...new Set((await unsent(db, ctx, jobs)).map((j) => j.card))] : [];
  return {
    next: nextOutLine(next, unreachable.size, ctx.league.timezone, by, texts),
    now: waiting.length ? whoLine(waiting, 0, by, texts) : null,
  };
}

/** Why nobody in this organization can be texted, or null when they can. */
export async function textsBlocked(contactRule: string): Promise<string | null> {
  if (contactRule === "email")
    return "This organization collects only email, so nobody is texted. Change that under Player contact info in the organization's settings.";
  return (await textingStatus()).ready
    ? null
    : "Texting isn't set up yet, so everything goes by email. The site admin's console shows why.";
}

async function send(
  ctx: SeasonContext,
  channel: Channel,
  to: Contact,
  message: { text: string; subject: string; lines: string[]; url: string; schedule?: string; key: string },
): Promise<SendResult> {
  if (channel === "text") return sendText(to.phone!, message.text);
  return sendEmail({
    from: leagueSender(ctx.league),
    to: to.email!,
    idempotencyKey: message.key,
    ...cardEmail(message),
  });
}

const cardEmail = (m: { subject: string; lines: string[]; url: string; schedule?: string }) =>
  noticeEmail({
    subject: m.subject,
    lines: m.lines,
    link: m.url,
    linkText: "Open your games",
    ...(m.schedule && { more: { link: m.schedule, linkText: "Score any game" } }),
  });

/** What a scorecard says, as a text and as an email. `all`: the season's games. */
function cardMessage(
  ctx: SeasonContext,
  all: SendGame[],
  names: Names,
  card: Pick<Scorecard, "playerId" | "kind" | "night" | "matchId" | "gameIds" | "playoffs" | "reminder">,
  url: string,
) {
  const schedule = card.kind === "ref" ? `${url}/schedule` : undefined;
  const zone = ctx.league.timezone;
  const games = card.gameIds.map((id) => all.find((g) => g.id === id)!);
  const team = (id: string | null) => (id && oneLine(names.teams.get(id))) || "Team";
  const name = names.players.get(card.playerId) ?? "";
  const list = games.map((g) =>
    [clockTime(g.startsAt!, zone), g.courtId && names.courts.get(g.courtId), `${team(g.home)} vs ${team(g.away)}`]
      .filter(Boolean)
      .join(" · "),
  );
  const keep = "Keep this link to yourself: anyone with it can act as you.";
  if (card.reminder)
    return {
      text: reminderText({ name, league: ctx.league.name, night: card.night, games: games.length, url }),
      subject: `Scores missing for ${shortNight(card.night)}: ${oneLine(ctx.league.name)}`,
      lines: [`Hi ${name || "there"},`, `These games on ${shortNight(card.night)} have no score yet. Please enter them:`, ...list, keep],
      url,
      schedule,
    };
  return {
    text: scorecardText({
      name,
      league: ctx.league.name,
      night: card.night,
      first: clockTime(games[0].startsAt!, zone),
      games: games.length,
      ref: card.kind === "ref",
      playoffs: card.playoffs,
      match: card.matchId ? { home: team(games[0].home), away: team(games[0].away) } : undefined,
      url,
      schedule,
    }),
    subject: `Your scorecard for ${shortNight(card.night)}: ${oneLine(ctx.league.name)}`,
    lines: [
      `Hi ${name || "there"},`,
      card.playoffs
        ? `Games on ${shortNight(card.night)}:`
        : card.kind === "ref"
          ? `You're reffing on ${shortNight(card.night)}:`
          : `Your games on ${shortNight(card.night)}:`,
      ...list,
      keep,
    ],
    url,
    schedule,
  };
}

/** One run's limits: when to stop starting new sends, and whether the email service said to slow down. */
interface Run {
  stopAt: number;
  emailBusy: boolean;
}

/** Resend takes about two emails a second. */
const EMAIL_GAP_MS = 600;

/** A ref's reminder is for the night: their links for single games, once turned off, count as off too. */
async function refTurnedOff(eventId: string, card: Scorecard) {
  if (!card.officialId) return false;
  const links = must<{ revoked_at: string | null; expires_at: string }[]>(
    await createAdminClient()
      .from("access_links")
      .select("revoked_at, expires_at")
      .eq("event_id", eventId)
      .eq("official_id", card.officialId)
      .eq("plays_on", card.night),
  );
  return links.every((l) => l.revoked_at) && links.some((l) => Date.parse(l.revoked_at!) < Date.parse(l.expires_at));
}

async function sendOne(
  ctx: SeasonContext,
  origin: string,
  { card, channel }: Job,
  season: Awaited<ReturnType<typeof upcoming>>,
  names: Names,
  contact: Contact | undefined,
  run: Run,
) {
  const db = createAdminClient();
  if (channel === "email" && run.emailBusy) return;
  const by = ctx.settings.channel;
  const args = { p_event: ctx.eventId, p_player: card.playerId, p_kind: sendKind(card), p_night: card.night, p_game: card.game };
  let { data: claim, error } = await db.rpc("claim_scorecard", { ...args, p_channel: channel, p_both: by === "both" });
  // The channel's migration hasn't landed (nor has the setting, so it's one message each)
  if (error?.code === "PGRST202") ({ data: claim, error } = await db.rpc("claim_scorecard", args));
  if (error) throw new Error(`Couldn't claim a scorecard: ${error.message}`);
  if (!claim) return;

  let result: SendResult = {};
  try {
    if (!channel) {
      const canText = by !== "email" && season.textsReady && season.rule !== "email";
      result.error = canText ? "No phone or email on file." : "No email on file.";
    } else {
      const who = card.officialId ? { officialId: card.officialId } : { playerId: card.playerId };
      const token =
        card.reminder && (await refTurnedOff(ctx.eventId, card)) ? null : await nightLink(ctx.eventId, who, card.night, card.matchId);
      if (!token) result.error = "Their link for this night was turned off.";
      else {
        result = await send(ctx, channel, contact!, {
          ...cardMessage(ctx, season.data.games, names, card, `${origin}${linkPath(token)}`),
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
      // None: the claim may have reused a row that has one
      ...(channel && { channel }),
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

async function loadNames(db: Db, ctx: SeasonContext, playerIds: string[], courtIds: string[]): Promise<Names> {
  const teams = must<{ id: string; name: string }[]>(await db.from("teams").select("id, name").eq("season_id", ctx.seasonId));
  const courts: { id: string; name: string; venues: { name: string; nickname: string | null } | null }[] = [];
  for (const ids of chunks([...new Set(courtIds)]))
    courts.push(...must<typeof courts>(await db.from("courts").select("id, name, venues(name, nickname)").in("id", ids)));
  const players: { id: string; first_name: string }[] = [];
  for (const ids of chunks([...new Set(playerIds)]))
    players.push(...must<typeof players>(await db.from("players").select("id, first_name").in("id", ids)));
  return {
    teams: new Map(teams.map((t) => [t.id, t.name])),
    courts: new Map(courts.map((c) => [c.id, venueLabel(c.venues, c.name)])),
    players: new Map(players.map((p) => [p.id, oneLine(p.first_name)])),
  };
}

/** Its kind in scorecard_sends: a reminder is claimed apart from the scorecard before it */
const sendKind = (card: Scorecard) => (card.reminder ? `remind_${card.kind}` : card.kind);

/** One message to send. Null channel: nobody to reach, which is logged as a failure. */
interface Job {
  card: Scorecard;
  channel: Channel | null;
}

/** The due ones with nothing recorded yet, or a clear failure left to retry. claim_scorecard has the last word. */
async function unsent(db: Db, ctx: SeasonContext, jobs: Job[]) {
  const key = (...parts: (string | null)[]) => parts.join("|");
  const from = jobs.map((j) => j.card.night).sort()[0];
  const rows = await everyRow<{
    player_id: string;
    kind: string;
    plays_on: string;
    game: string;
    channel: string | null;
    status: string;
    attempts: number;
  }>((a, b) =>
    db
      .from("scorecard_sends")
      .select("player_id, kind, plays_on, game, channel, status, attempts")
      .eq("event_id", ctx.eventId)
      .gte("plays_on", from)
      .order("id")
      .range(a, b),
  );
  const done = new Set(
    rows.filter((r) => r.status !== "failed" || r.attempts >= 3).map((r) => key(r.player_id, r.kind, r.plays_on, r.game, r.channel)),
  );
  return jobs.filter((j) => !done.has(key(j.card.playerId, sendKind(j.card), j.card.night, j.card.game, j.channel)));
}

/** One run of the scheduler: sends what's due, season by season, until `stopAt`. */
export async function runScorecards(origin: string, stopAt: number) {
  const db = createAdminClient();
  // Only seasons where something could be due: looking through every one each minute is what used up the CPU time
  const { data: likely, error: dueError } = await db.rpc("scorecards_due");
  if (dueError) console.error("Scorecards: looking through every season", dueError.message);
  // Better every season than a text nobody gets
  const { data: every, error } = dueError
    ? await db.from("events").select("id, seasons!inner(archived_at)").eq("scorecards_auto", true).is("seasons.archived_at", null)
    : { data: null, error: null };
  if (error) return console.error("Scorecards: couldn't load seasons", error.message);
  const events = every ? every.map((e) => e.id as string) : (likely as string[]);
  const run: Run = { stopAt, emailBusy: false };
  for (const id of events) {
    if (Date.now() >= run.stopAt) return;
    // One season's trouble doesn't stop the others
    try {
      const ctx = await seasonContext(db, id);
      if (!ctx) continue;
      const season = await upcoming(db, ctx);
      const due = dueNow([...season.cards, ...season.reminders], Date.now());
      if (!due.length) continue;
      const contacts = await contactsOf(
        db,
        due.map((c) => c.playerId),
      );
      const all = due.flatMap((card): Job[] => {
        const ways = channelsFor(ctx.settings.channel, contacts.get(card.playerId), season.textsReady, season.rule);
        return (ways.length ? ways : [null]).map((channel) => ({ card, channel }));
      });
      const jobs = await unsent(db, ctx, all);
      if (!jobs.length) continue;
      const names = await loadNames(
        db,
        ctx,
        jobs.map((j) => j.card.playerId),
        season.data.games.flatMap((g) => g.courtId ?? []),
      );
      // One at a time, claimed just before it goes, so a run that's out of time leaves the rest for the next one
      for (const job of jobs) {
        if (Date.now() >= run.stopAt) return;
        await sendOne(ctx, origin, job, season, names, contacts.get(job.card.playerId), run);
      }
    } catch (e) {
      console.error("Scorecards failed for a season", e);
    }
  }
}

/**
 * A made-up scorecard to the signed-in admin and nobody else, sent the way the season sends: to their account's own
 * email, and to a verified phone of the account's own. One a minute, ten a day.
 */
export async function testScorecard(eventId: string, user: User, origin: string): Promise<{ error: string } | { sent: SendBy }> {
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
    text: scorecardText({ test: true, name, league: ctx.league.name, night, first: "6:15 PM", games: 2, ref: false, url }),
    subject: `Test scorecard: ${oneLine(ctx.league.name)}`,
    lines: [
      "This is a test. The games are made up, and a real scorecard carries the person's own link.",
      `Your games on ${shortNight(night)}:`,
      "6:15 PM · RP Court 1 · Net Ninjas vs Sandy Setters",
      "7:15 PM · RP Court 2 · Net Ninjas vs Dig Deep",
    ],
    url,
    key: `scorecard-test-${user.id}-${Date.now()}`,
  };
  const ways = channelsFor(ctx.settings.channel, contact, texting.ready, rule);
  const sent = await Promise.all(ways.map((way) => send(ctx, way, contact, message)));
  const failed = sent.find((r) => r.error);
  return failed ? { error: failed.error! } : { sent: ways.length > 1 ? "both" : ways[0] };
}

// ---------------------------------------------------------------------------
// Send scorecards now: an admin's backup, whatever the season's switch says
// ---------------------------------------------------------------------------
/** The night to send for (tonight, else the next with games), its games, and the season's refs. */
async function refNight(db: Db, ctx: SeasonContext) {
  const { data, rule, textsReady } = await upcoming(db, ctx);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.league.timezone }).format(new Date());
  const playable = data.games
    .filter((g) => g.night && g.night >= today && g.startsAt && g.home && g.away && !g.off)
    .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!) || a.id.localeCompare(b.id));
  // Once a night's games are all finished, it's the next one
  const night = playable
    .filter((g) => !g.done)
    .map((g) => g.night!)
    .sort()[0];
  const games = playable.filter((g) => g.night === night);
  // One link for the night each, finished games included; a ref with none of their own gets the night's
  const refs = data.officials.map((o) => {
    const everyone = (g: SendGame) => !!g.playoffs && ctx.settings.playoffs === "all";
    const own = games.filter((g) => everyone(g) || refFor(g, data.assignments) === o.officialId);
    // "The games" rather than "you're reffing"
    const shared = !own.length || own.some(everyone);
    return { ...o, own: own.length, shared, gameIds: (own.length ? own : games).map((g) => g.id) };
  });
  return { night, games, refs, all: data.games, textsReady: textsReady && rule !== "email" };
}

export interface RefChoice {
  officialId: string;
  name: string;
  /** Their own games that night */
  games: number;
  phone: boolean;
  email: boolean;
  /** The ways the season would send theirs */
  usual: Channel[];
}

/** Who could be sent a scorecard now, for the admin to pick from: names and which ways each can be reached, never contacts. */
export async function refsToSend(eventId: string): Promise<{ error: string } | { night: string; textsOff: boolean; refs: RefChoice[] }> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx || ctx.archived) return { error: "This season is archived." };
  if (!ctx.settings.entry.includes("refs"))
    return { error: "Refs don't enter scores this season. Pick Refs under Scorecards in the season's settings first." };
  const { night, refs, textsReady } = await refNight(db, ctx);
  if (!refs.length) return { error: "This season has no refs yet. Add them on its Referees page." };
  if (!night) return { error: "There are no games coming up." };
  const ids = refs.map((r) => r.playerId);
  const [contacts, people] = await Promise.all([
    contactsOf(db, ids),
    everyRow<{ id: string; first_name: string; last_name: string }>((a, b) =>
      db.from("players").select("id, first_name, last_name").in("id", ids).order("id").range(a, b),
    ),
  ]);
  const names = new Map(people.map((p) => [p.id, `${p.first_name} ${p.last_name}`.trim()]));
  return {
    night,
    textsOff: !textsReady,
    refs: refs
      .map((r) => ({
        officialId: r.officialId,
        name: names.get(r.playerId) || "A ref",
        games: r.own,
        phone: !!contacts.get(r.playerId)?.phone,
        email: !!contacts.get(r.playerId)?.email,
        usual: channelsFor(ctx.settings.channel, contacts.get(r.playerId), textsReady, ""),
      }))
      .sort((a, b) => Number(!a.games) - Number(!b.games) || a.name.localeCompare(b.name)),
  };
}

/** Sends the picked refs their link for `night` now. `once`: not to one who was sent theirs already. The caller has checked the league admin. */
export async function sendRefsNow(
  eventId: string,
  origin: string,
  night: string,
  picks: { officialId: string; text: boolean; email: boolean }[],
  once = false,
): Promise<{ error: string } | { sent: number; failed: string[] }> {
  const db = await createClient();
  const ctx = await seasonContext(db, eventId);
  if (!ctx || ctx.archived) return { error: "This season is archived." };
  if (!ctx.settings.entry.includes("refs")) return { error: "Refs don't enter scores this season." };
  const now = await refNight(db, ctx);
  if (now.night !== night) return { error: "The schedule changed. Close this and open it again." };
  const chosen = now.refs.flatMap((ref) => {
    const pick = picks.find((p) => p.officialId === ref.officialId);
    return pick && (pick.text || pick.email) ? [{ ref, pick }] : [];
  });
  if (!chosen.length) return { error: "Pick at least one ref, and text or email." };
  const cards = chosen.map(({ ref }) => ({
    playerId: ref.playerId,
    kind: "ref" as const,
    night,
    matchId: null,
    gameIds: ref.gameIds,
    playoffs: ref.shared,
  }));
  const [contacts, names] = await Promise.all([
    contactsOf(
      db,
      cards.map((c) => c.playerId),
    ),
    loadNames(
      db,
      ctx,
      cards.map((c) => c.playerId),
      now.games.flatMap((g) => g.courtId ?? []),
    ),
  ]);
  const texts: { playerId: string; to: string; body: string }[] = [];
  const emails: { playerId: string; mail: Parameters<typeof sendEmails>[0][number] }[] = [];
  const failed: string[] = [];
  const who = (playerId: string) => names.players.get(playerId) || "A ref";
  for (const [i, { ref, pick }] of chosen.entries()) {
    const contact = contacts.get(ref.playerId);
    const token = (await nightLink(ctx.eventId, { officialId: ref.officialId }, night, null, true))!;
    const m = cardMessage(ctx, now.all, names, cards[i], `${origin}${linkPath(token)}`);
    if (pick.text) {
      if (now.textsReady && contact?.phone) texts.push({ playerId: ref.playerId, to: contact.phone, body: m.text });
      else failed.push(`${who(ref.playerId)}: ${now.textsReady ? "no phone on file" : "texting is off"}`);
    }
    if (pick.email) {
      if (contact?.email)
        emails.push({ playerId: ref.playerId, mail: { from: leagueSender(ctx.league), to: contact.email, ...cardEmail(m) } });
      else failed.push(`${who(ref.playerId)}: no email on file`);
    }
  }
  // Claimed before anything goes, so the scheduler or another admin can't send the same one meanwhile
  const claims = await claimByHand(
    ctx.eventId,
    night,
    [
      ...texts.map((t) => ({ playerId: t.playerId, channel: "text" as const })),
      ...emails.map((e) => ({ playerId: e.playerId, channel: "email" as const })),
    ],
    once,
  );
  const mine = (channel: Channel) => (x: { playerId: string }) => {
    const ok = claims.has(`${channel}:${x.playerId}`);
    if (!ok) failed.push(`${who(x.playerId)} (${channel}): already sent, or on its way`);
    return ok;
  };
  const textsOut = texts.filter(mine("text"));
  const emailsOut = emails.filter(mine("email"));
  const [texted, emailed] = await Promise.all([
    Promise.all(textsOut.map((t) => sendText(t.to, t.body))),
    emailsOut.length ? sendEmails(emailsOut.map((e) => e.mail)) : [],
  ]);
  const done = [
    ...textsOut.map((t, i) => ({ playerId: t.playerId, channel: "text" as const, result: texted[i] })),
    ...emailsOut.map((e, i) => ({ playerId: e.playerId, channel: "email" as const, result: emailed[i] })),
  ];
  for (const d of done) {
    const { error, unknown } = d.result;
    // The provider's words can quote the number or address
    if (error) failed.push(`${who(d.playerId)} (${d.channel}): ${error.replace(/\S+@\S+|\+?\d[\d ().-]{6,}\d/g, "…")}`);
    const claim = claims.get(`${d.channel}:${d.playerId}`)!;
    // One that already went stays "sent", whatever happened to this one
    if (error && claim.wasSent) continue;
    const { error: saved } = await createAdminClient()
      .from("scorecard_sends")
      .update({
        status: unknown ? "unknown" : error ? "failed" : "sent",
        error: error?.slice(0, 300) ?? null,
        sent_at: error ? null : new Date().toISOString(),
      })
      .eq("id", claim.id);
    if (saved) console.error("Couldn't record a scorecard sent by hand", saved.message);
  }
  return { sent: done.filter((d) => !d.result.error).length, failed };
}

/** The scorecard_sends row of each ref's card for the night, made if needed. One being sent this minute is left out. */
async function claimByHand(eventId: string, night: string, asked: { playerId: string; channel: Channel }[], once: boolean) {
  const db = createAdminClient();
  type Row = { id: string; player_id: string; channel: Channel; status: string; claimed_at: string };
  const columns = "id, player_id, channel, status, claimed_at";
  const card = { event_id: eventId, kind: "ref", plays_on: night, game: "" };
  const before = must<Row[]>(
    await db.from("scorecard_sends").select(columns).eq("event_id", eventId).eq("kind", "ref").eq("plays_on", night).eq("game", ""),
  );
  // Per-game ones count too
  const had = once
    ? must<{ player_id: string }[]>(
        await db
          .from("scorecard_sends")
          .select("player_id")
          .eq("event_id", eventId)
          .eq("kind", "ref")
          .eq("plays_on", night)
          .neq("status", "failed"),
      )
    : [];
  const wanted = asked.filter((w) => !had.some((h) => h.player_id === w.playerId));
  const at = (list: Row[], w: (typeof wanted)[number]) => list.find((x) => x.player_id === w.playerId && x.channel === w.channel);
  const missing = wanted.filter((w) => !at(before, w));
  const made = missing.length
    ? must<Row[]>(
        await db
          .from("scorecard_sends")
          .upsert(
            missing.map((w) => ({ ...card, player_id: w.playerId, channel: w.channel, status: "sending" })),
            { onConflict: "event_id,player_id,kind,plays_on,game,channel", ignoreDuplicates: true },
          )
          .select(columns),
      )
    : [];
  const out = new Map<string, { id: string; wasSent: boolean }>();
  for (const w of wanted) {
    const row = at(made, w) ?? at(before, w);
    const busy = !at(made, w) && row?.status === "sending" && Date.now() - Date.parse(row.claimed_at) < 2 * 60_000;
    if (row && !busy) out.set(`${w.channel}:${w.playerId}`, { id: row.id, wasSent: row.status === "sent" });
  }
  return out;
}
