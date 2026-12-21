import { publicSeasonPath } from "@/app/paths";
import { toCalendar, type CalendarEvent } from "@/lib/games/calendar";
import { outboundOrigin } from "@/lib/site-url";
import { createPublicClient } from "@/lib/supabase/server";
import { loadTeam } from "@/lib/team-load";

const missing = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * A team's calendar feed, /api/calendar/<team id>.ics. Always read as an anonymous visitor (calendar apps have no
 * login, and the answer is cached for everyone), so a private season's feed doesn't exist.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!file.endsWith(".ics")) return missing();
  const data = await loadTeam(createPublicClient(), file.slice(0, -4));
  if (!data) return missing();
  const { org, league, season, team } = data;
  // Cached for everyone, so only the configured address goes in, never the one this request claims
  const origin = await outboundOrigin();
  const url = origin ? `${origin}${publicSeasonPath(org.slug, league, season.slug)}/teams/${team.id}` : undefined;

  const events = data.games.flatMap((g): CalendarEvent[] => {
    const start = g.startsAt ?? g.date;
    if (!g.id || !start) return [];
    const off = g.status === "cancelled" ? "Cancelled: " : g.status === "postponed" ? "Postponed: " : "";
    return [
      {
        uid: `${g.id}@recgames.app`,
        start: g.startsAt ? new Date(start).toISOString() : start,
        minutes: g.minutes,
        summary: `${off}${team.name} vs ${g.opponent}`,
        location: [g.venue, g.court, g.address].filter(Boolean).join(", "),
        description: [
          league.name,
          g.playoff,
          g.result && `${g.status === "forfeit" ? "Forfeit: " : ""}${g.result} ${g.score}${g.sets ? ` (${g.sets})` : ""}`,
        ]
          .filter(Boolean)
          .join("\n"),
        url,
        status: g.status === "cancelled" ? "CANCELLED" : g.status === "postponed" ? "TENTATIVE" : "CONFIRMED",
      },
    ];
  });

  return new Response(toCalendar(`${team.name} · ${season.name}`, league.timezone, events, new Date()), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="team.ics"',
      // Calendar apps ask every few hours; a change or a season made private shows within 15 minutes
      "Cache-Control": "public, max-age=900, s-maxage=900",
    },
  });
}
