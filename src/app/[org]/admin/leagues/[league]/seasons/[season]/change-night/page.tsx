import type { Metadata } from "next";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { loadNights, reach, scheduleLink } from "@/lib/night-change";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { textsBlocked } from "@/lib/scorecards";
import { seasonContext, todayIn } from "@/lib/scores";
import { linkOrigin } from "@/lib/site-url";
import { loadSeason } from "../../load";
import { changeNight } from "./actions";
import { NightForm } from "./night-form";

export const metadata: Metadata = { title: "Change a night" };
/** Telling a whole season can take a while */
export const maxDuration = 60;

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/change-night">["params"];

export default function ChangeNightPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Change a night">Loading…</Page>}>
      <ChangeNight params={params} />
    </Suspense>
  );
}

async function ChangeNight({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const back = { href: `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`, label: season.name };
  const { data: event } = await supabase.from("events").select("id").eq("season_id", season.id).single<{ id: string }>();
  const ctx = event && (await seasonContext(supabase, event.id));
  if (!ctx) throw new Error("Couldn't load the season");
  const { nights, people, version } = await loadNights(supabase, ctx);
  const everyone = [...new Set([...people.roster, ...people.officials].map((p) => p.playerId))];
  const [reachable, texts, link] = await Promise.all([
    reach(supabase, ctx, org.contact_rule, everyone),
    textsBlocked(org.contact_rule),
    scheduleLink(await linkOrigin(), org.slug, ctx),
  ]);
  return (
    <Page title="Change a night" back={back}>
      {season.archived_at ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">This season is archived. Unarchive it to change its nights.</p>
      ) : (
        <NightForm
          nights={nights}
          people={people}
          reachable={reachable.map((r) => r.playerId)}
          today={todayIn(league.timezone)}
          league={league.name}
          link={link}
          by={texts || ctx.settings.channel === "email" ? "email" : ctx.settings.channel}
          version={version}
          save={changeNight.bind(null, league.id, ctx.eventId)}
        />
      )}
    </Page>
  );
}
