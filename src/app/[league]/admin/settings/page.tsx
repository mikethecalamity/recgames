import type { Metadata } from "next";
import { Suspense } from "react";
import { AutoSaveForm } from "@/components/form";
import { Segmented } from "@/components/segmented";
import { Card, Field, Input, Page, Select, Switch } from "@/components/ui";
import { requireLeagueAdmin } from "@/lib/auth";
import { SCORECARD_MODES } from "@/lib/games/scorecard";
import { SPORTS, sportOf, tiebreakersFor } from "@/lib/games/sports";
import type { Tiebreaker } from "@/lib/games/standings";
import type { League } from "@/lib/types";
import { saveLeagueSettings } from "../actions";
import { MatchFormat } from "./match-format";
import { TiebreakerEditor } from "./tiebreaker-editor";

export const metadata: Metadata = { title: "Settings" };

const TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona (no daylight saving)"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const;

export default function LeagueSettingsPage({ params }: PageProps<"/[league]/admin/settings">) {
  return (
    <Suspense fallback={<Page title="Settings">Loading…</Page>}>
      <LeagueAdmin params={params} />
    </Suspense>
  );
}

async function LeagueAdmin({ params }: { params: PageProps<"/[league]/admin/settings">["params"] }) {
  const { league: slug } = await params;
  const { league } = await requireLeagueAdmin(slug);
  return (
    <Page title="Settings" back={{ href: `/${league.slug}/admin`, label: league.name }}>
      <p className="text-sm text-neutral-500">These are the league&apos;s defaults. Each season starts with them and can change them.</p>
      <LeagueSettings league={league} />
    </Page>
  );
}

function LeagueSettings({ league }: { league: League }) {
  const sport = sportOf(league.sport);
  const allowed = tiebreakersFor(sport);
  const picked = (league.tiebreakers ?? []).filter((t): t is Tiebreaker => (allowed as string[]).includes(t));
  const zone = TIME_ZONES.some(([v]) => v === league.timezone) ? league.timezone : "America/New_York";
  return (
    <AutoSaveForm action={saveLeagueSettings.bind(null, league.slug)} className="space-y-6">
      <Card title="League">
        <Field label="League name">
          <Input name="name" defaultValue={league.name} required />
        </Field>
        <Field label="League homepage (optional)" hint="Your league's own website. Shown on the league page.">
          <Input
            name="homepage_url"
            inputMode="url"
            autoCapitalize="none"
            defaultValue={league.homepage_url ?? ""}
            placeholder="https://yourleague.com"
          />
        </Field>
        <Switch
          name="is_private"
          label="Private league"
          hint="Only the league's admins can see it. Turn off to let anyone with the link see it."
          defaultChecked={league.is_private}
        />
        <Field label="Sport" hint="Changing it resets the tiebreakers and match format to that sport's.">
          <Select name="sport" defaultValue={sport.key}>
            {SPORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Time zone" hint="Start times and link expiry (midnight) use it.">
          <Select name="timezone" defaultValue={zone}>
            {TIME_ZONES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card title="Scorecards">
        <Segmented name="scorecard_mode" label="Who enters scores" defaultValue={league.scorecard_mode} options={SCORECARD_MODES} />
      </Card>

      <Card title="Standings">
        <TiebreakerEditor key={sport.key} sport={sport.key} defaultValue={picked.length ? picked : sport.tiebreakers} />
      </Card>

      {sport.scoring === "sets" ? (
        <Card title="Regular season match format">
          <p className="-mt-2 text-sm text-neutral-500">Playoff brackets set their own match length.</p>
          <MatchFormat
            key={sport.key}
            set={sport.set}
            kind={league.set_format === "best_of" ? "best_of" : "fixed"}
            sets={league.sets_per_match}
          />
        </Card>
      ) : (
        <>
          <input type="hidden" name="set_format" value="fixed" />
          <input type="hidden" name="sets_per_match" value="1" />
        </>
      )}
    </AutoSaveForm>
  );
}
