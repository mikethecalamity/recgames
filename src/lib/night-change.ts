import "server-only";
import { publicSeasonPath } from "@/app/paths";
import { leagueSender, noticeEmail, sendEmails } from "./email";
import { changeText, type ChangeNight, type People } from "./games/night-change";
import { channelsFor } from "./games/scorecard-send";
import { refFor } from "./games/scorecard";
import { oneLine } from "./one-line";
import { chunks, everyRow } from "./paged";
import { textsBlocked } from "./scorecards";
import { sendData, type SeasonContext } from "./scores";
import type { SendResult } from "./send-result";
import { sendText } from "./sms";
import { createPublicClient, type createClient } from "./supabase/server";

/** Changing a whole night: what's there now, and telling people. The rules are in games/night-change.ts. */

type Db = Awaited<ReturnType<typeof createClient>>;

/** The season's nights with their games, refs and people. Session client: row-level security applies. */
export async function loadNights(db: Db, ctx: SeasonContext): Promise<{ version: number; nights: ChangeNight[]; people: People }> {
  // First, so it's never newer than the rest
  const { data: event, error } = await db
    .from("events")
    .select("schedule_version")
    .eq("id", ctx.eventId)
    .single<{ schedule_version: number }>();
  if (error) throw new Error(`Couldn't load the season: ${error.message}`);
  const [days, data, states] = await Promise.all([
    everyRow<{ id: string; plays_on: string; is_playoffs: boolean; is_blackout: boolean }>((a, b) =>
      db.from("event_days").select("id, plays_on, is_playoffs, is_blackout").eq("event_id", ctx.eventId).order("plays_on").range(a, b),
    ),
    sendData(db, ctx),
    everyRow<{ id: string; status: string; result_status: string; match_sets: { set_number: number }[] }>((a, b) =>
      db.from("matches").select("id, status, result_status, match_sets(set_number)").eq("event_id", ctx.eventId).order("id").range(a, b),
    ),
  ]);
  // The same test as the database's can_move
  const open = new Set(
    states
      .filter((m) => m.result_status === "none" && (m.status === "scheduled" || m.status === "postponed") && !m.match_sets.length)
      .map((m) => m.id),
  );
  const byDay = Map.groupBy(data.games, (g) => g.dayId);
  return {
    version: event.schedule_version,
    nights: days.map((d) => {
      const games = byDay.get(d.id) ?? [];
      return {
        id: d.id,
        date: d.plays_on,
        playoffs: d.is_playoffs,
        off: d.is_blackout,
        games: games.filter((g) => open.has(g.id)).map((g) => ({ home: g.home, away: g.away, officialId: refFor(g, data.assignments) })),
        stays: games.some((g) => !open.has(g.id)),
      };
    }),
    people: { roster: data.roster.map((r) => ({ playerId: r.playerId, teamId: r.teamId })), officials: data.officials },
  };
}

type Contact = { player_id: string; email: string | null; phone: string | null };

/** How each person would be reached, the way the season sends scorecards. Contacts stay on the server. */
export async function reach(db: Db, ctx: SeasonContext, contactRule: string, playerIds: string[]) {
  const texts = !(await textsBlocked(contactRule));
  const contacts: Contact[] = [];
  for (const ids of chunks(playerIds)) {
    const { data, error } = await db.from("player_contacts").select("player_id, email, phone").in("player_id", ids);
    if (error) throw new Error(`Couldn't load contacts: ${error.message}`);
    contacts.push(...(data as Contact[]));
  }
  return contacts.flatMap((c) => {
    const ways = channelsFor(ctx.settings.channel, c, texts, contactRule);
    return ways.length
      ? [{ playerId: c.player_id, email: ways.includes("email") ? c.email : null, phone: ways.includes("text") ? c.phone : null }]
      : [];
  });
}

/** The public schedule, or null when the public can't open it. */
export async function scheduleLink(origin: string, orgSlug: string, ctx: SeasonContext): Promise<string | null> {
  const { data } = await createPublicClient().from("seasons").select("id").eq("id", ctx.seasonId).maybeSingle();
  return data ? `${origin}${publicSeasonPath(orgSlug, ctx.league, ctx.seasonSlug)}` : null;
}

/** Sends the message once to each address. Returns how it went, to show the admin: `ids` is everyone it was meant for. */
export async function tellPeople(
  ctx: SeasonContext,
  ids: string[],
  people: Awaited<ReturnType<typeof reach>>,
  subject: string,
  message: string,
  link: string | null,
): Promise<{ told: number; said: string }> {
  const emails = [...new Set(people.flatMap((p) => p.email?.trim().toLowerCase() || []))];
  const phones = [...new Set(people.flatMap((p) => p.phone ?? []))];
  const mail = noticeEmail({ subject: `${oneLine(ctx.league.name)}: ${subject}`, lines: [message], link, linkText: "See the schedule" });
  const results = new Map<string, SendResult>();
  const text = changeText(ctx.league.name, message, link);
  const queue = [...phones];
  await Promise.all([
    sendEmails(emails.map((to) => ({ from: leagueSender(ctx.league), to, ...mail }))).then((all) =>
      all.forEach((r, i) => results.set(emails[i], r)),
    ),
    // Ten texts at a time
    ...Array.from({ length: 10 }, async () => {
      for (let to = queue.pop(); to; to = queue.pop()) results.set(to, await sendText(to, text));
    }),
  ]);
  const got = (at: string | null | undefined) => {
    const r = at ? results.get(at) : undefined;
    return !!r && (!r.error || !!r.unknown);
  };
  const told = people.filter((p) => got(p.email?.trim().toLowerCase()) || got(p.phone)).length;
  const missed = ids.length - told;
  const why = [...results.values()].find((r) => r.error)?.error;
  const said =
    `Told ${told} of ${ids.length} ${ids.length === 1 ? "person" : "people"}.` +
    (missed ? ` ${missed} couldn't be reached${why ? ` (${why})` : ": no phone or email on file"}.` : "");
  return { told, said };
}
