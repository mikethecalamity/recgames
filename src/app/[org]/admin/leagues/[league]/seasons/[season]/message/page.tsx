import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { reach } from "@/lib/night-change";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { textsBlocked } from "@/lib/scorecards";
import { seasonContext, sendData } from "@/lib/scores";
import { loadSeason } from "../../load";
import { sendMessage } from "./actions";
import { MessageForm } from "./message-form";

export const metadata: Metadata = { title: "Send a message" };
/** Reaching a whole season can take a while */
export const maxDuration = 60;

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/message">["params"];

export default function MessagePage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Send a message">Loading…</Page>}>
      <SendMessage params={params} />
    </Suspense>
  );
}

async function SendMessage({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const back = { href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name };
  const { data: event } = await supabase.from("events").select("id").eq("season_id", season.id).single<{ id: string }>();
  const ctx = event && (await seasonContext(supabase, event.id));
  if (!ctx) throw new Error("Couldn't load the season");
  const [{ roster, officials }, { data: teams, error }] = await Promise.all([
    sendData(supabase, ctx),
    supabase.from("teams").select("id, name").eq("season_id", season.id).order("name").returns<{ id: string; name: string }[]>(),
  ]);
  if (error) throw new Error(`Couldn't load the teams: ${error.message}`);
  const everyone = [...new Set([...roster, ...officials].map((p) => p.playerId))];
  const [reachable, noTexts] = await Promise.all([reach(supabase, ctx, org.contact_rule, everyone), textsBlocked(org.contact_rule)]);
  return (
    <Page title="Send a message" back={back}>
      {season.archived_at ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">This season is archived. Unarchive it to message its players.</p>
      ) : (
        <MessageForm
          teams={teams}
          people={{ roster: roster.map((r) => ({ playerId: r.playerId, teamId: r.teamId })), officials }}
          reachable={reachable.map((r) => r.playerId)}
          league={league.name}
          by={noTexts ? "email" : ctx.settings.channel}
          send={sendMessage.bind(null, league.id, ctx.eventId)}
        />
      )}
    </Page>
  );
}
