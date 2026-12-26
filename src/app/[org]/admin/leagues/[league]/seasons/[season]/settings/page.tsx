import type { Metadata } from "next";
import { Suspense } from "react";
import { publicLeaguePath } from "@/app/paths";
import { AutoSaveForm } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { AddressForm } from "@/components/web-address";
import { loadLeagueBySlugs } from "@/lib/org-load";
import { leagueAdminPath } from "@/lib/organizations";
import { loadSponsorList, logoPathFor } from "@/lib/sponsors";
import type { ScoreRole } from "@/lib/games/scorecard";
import type { PlayoffRefs, RefCards, SendBy } from "@/lib/games/scorecard-send";
import { nextScorecards, textsBlocked } from "@/lib/scorecards";
import { LogoCard } from "../../../../../brand/cards";
import { SponsorModes } from "../../../../../brand/sponsor-modes";
import { saveSeason, saveSeasonAddress } from "../../actions";
import { loadSeason } from "../../load";
import { ResetOnLeave } from "@/components/reset-on-leave";
import { DivisionsCard } from "./divisions-card";
import { SeasonDates, TemplateDays } from "./season-dates";
import { SeasonOverrides } from "./season-overrides";

export const metadata: Metadata = { title: "Season settings" };

type Params = PageProps<"/[org]/admin/leagues/[league]/seasons/[season]/settings">["params"];

export default function SeasonSettingsPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<Page title="Season settings">Loading…</Page>}>
      <SeasonSettings params={params} />
    </Suspense>
  );
}

async function SeasonSettings({ params }: { params: Params }) {
  const { org: orgSlug, league: leagueSlug, season: seasonSlug } = await params;
  const { league, org, supabase, season } = await loadSeason((await loadLeagueBySlugs(orgSlug, leagueSlug)).league.id, seasonSlug);
  const { data: event } = await supabase
    .from("events")
    .select("*") // tolerates columns that haven't landed yet
    .eq("season_id", season.id)
    .maybeSingle<{
      id: string;
      weekdays: number[];
      regular_weeks: number | null;
      score_entry?: ScoreRole[] | null;
      scorecard_lead?: number | null;
      scorecard_remind?: number | null;
      scorecard_refs?: RefCards | null;
      scorecard_playoffs?: PlayoffRefs | null;
      scorecard_days?: number | null;
      scorecard_channel?: SendBy | null;
      scorecards_auto?: boolean;
      show_captains?: boolean;
      tiebreakers: string[] | null;
      standings_columns?: string[] | null;
      set_format: "fixed" | "best_of" | null;
      sets_per_match: number | null;
    }>();
  const { data: everyDay } = event
    ? await supabase
        .from("event_days")
        .select("*")
        .eq("event_id", event.id)
        .returns<{ plays_on: string; is_blackout: boolean; is_playoffs: boolean; moved?: boolean }[]>()
    : { data: [] };
  const days = (everyDay ?? []).filter((d) => !d.is_playoffs);
  const { data: divisions } = await supabase
    .from("divisions")
    .select("id, name, teams(count)")
    .eq("season_id", season.id)
    .order("sort_order")
    .returns<{ id: string; name: string; teams: { count: number }[] }[]>();
  const { count: seeded } = event
    ? await supabase
        .from("matches")
        .select("id", { count: "exact", head: true })
        .eq("event_id", event.id)
        .not("bracket_id", "is", null)
        .not("home_team_id", "is", null)
    : { count: 0 };
  const next = event ? await nextScorecards(event.id) : { next: "", now: null };
  const textsOff = await textsBlocked(org.contact_rule);
  const ownSponsors = await loadSponsorList(supabase, org.id, league.id, season.id);
  const base = `${leagueAdminPath(org.slug, league.slug)}/seasons/${season.slug}`;

  return (
    <Page title="Season settings" back={{ href: base, label: season.name }}>
      {season.is_template ? null : season.archived_at ? (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          This season is archived, so its logo and sponsors are read-only. Unarchive it to change them.
        </p>
      ) : (
        <LogoCard level="season" id={season.id} logoPath={season.logo_path ?? null} inherited={logoPathFor(org, league)} />
      )}
      <Card title={season.is_template ? "Template" : "Season"}>
        {/* saveSeason also writes the dates, so it carries the current ones along */}
        <AutoSaveForm key={`${season.starts_on}-${season.ends_on}`} action={saveSeason.bind(null, league.id, season.id)}>
          <Field label="Name">
            <Input name="name" defaultValue={season.name} required autoComplete="off" />
          </Field>
          <input type="hidden" name="starts_on" value={season.starts_on ?? ""} />
          <input type="hidden" name="ends_on" value={season.ends_on ?? ""} />
        </AutoSaveForm>
        {!season.is_template && (
          <AddressForm
            key={season.slug}
            action={saveSeasonAddress.bind(null, league.id, season.id)}
            base={publicLeaguePath(org.slug, league)}
            slug={season.slug}
          />
        )}
      </Card>
      {season.is_template ? (
        <TemplateDays seasonId={season.id} weeks={event?.regular_weeks ?? 14} weekdays={event?.weekdays ?? []} />
      ) : (
        <SeasonDates
          // Next keeps a visited page as it was: start over once Change a night has moved something
          key={days
            .filter((d) => d.moved)
            .map((d) => d.plays_on)
            .sort()
            .join()}
          seasonId={season.id}
          startsOn={season.starts_on ?? ""}
          endsOn={season.ends_on}
          weeks={event?.regular_weeks ?? null}
          weekdays={event?.weekdays ?? []}
          blackouts={days.filter((d) => d.is_blackout).map((d) => d.plays_on)}
          moved={days.filter((d) => d.moved).map((d) => d.plays_on)}
          playoffs={(everyDay ?? [])
            .filter((d) => d.is_playoffs && !d.is_blackout)
            .map((d) => d.plays_on)
            .sort()}
        />
      )}
      {/* Teams and imports change divisions too: start from what's saved on every visit */}
      <ResetOnLeave>
        <DivisionsCard
          leagueId={league.id}
          seasonId={season.id}
          initial={{ on: !!season.divisions_on, counts: season.cross_division_counts !== false, divisions: divisions ?? [] }}
          teams={Object.fromEntries((divisions ?? []).map((d) => [d.id, d.teams[0]?.count ?? 0]))}
          seeded={!!seeded}
          archived={!!season.archived_at}
        />
      </ResetOnLeave>
      {event && (
        <SeasonOverrides
          seasonId={season.id}
          league={league}
          archived={!!season.archived_at}
          template={season.is_template}
          next={next}
          textsOff={textsOff}
          season={{
            score_entry: event.score_entry ?? null,
            scorecard_lead: event.scorecard_lead ?? null,
            scorecard_remind: event.scorecard_remind ?? null,
            scorecard_refs: event.scorecard_refs ?? null,
            scorecard_playoffs: event.scorecard_playoffs ?? null,
            scorecard_days: event.scorecard_days ?? null,
            scorecard_channel: event.scorecard_channel ?? null,
            scorecards_auto: !!event.scorecards_auto,
            show_captains: !!event.show_captains,
            tiebreakers: event.tiebreakers,
            standings_columns: event.standings_columns ?? null,
            set_format: event.set_format,
            sets_per_match: event.sets_per_match,
          }}
        />
      )}
      {!season.is_template && (
        <Card title="Sponsors">
          <SponsorModes
            level="season"
            id={season.id}
            mode={season.sponsors_mode ?? "league"}
            initial={ownSponsors}
            readOnly={!!season.archived_at}
          />
        </Card>
      )}
    </Page>
  );
}
