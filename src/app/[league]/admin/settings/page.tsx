import type { Metadata } from "next";
import { Suspense } from "react";
import { AutoSaveForm } from "@/components/form";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";
import { Card, Field, Input, Page, Select, Switch } from "@/components/ui";
import { requireLeagueAdmin } from "@/lib/auth";
import { SCORECARD_MODES } from "@/lib/games/scorecard";
import { DEFAULT_TIEBREAKERS, TIEBREAKERS, type Tiebreaker } from "@/lib/games/standings";
import type { League } from "@/lib/types";
import { saveLeagueSettings } from "../actions";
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
  const tiebreakers = (league.tiebreakers ?? []).filter((t): t is Tiebreaker => (TIEBREAKERS as readonly string[]).includes(t));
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
        <Field label="Sport">
          <Input name="sport" defaultValue={league.sport} placeholder="volleyball" maxLength={60} />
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
        <TiebreakerEditor defaultValue={tiebreakers.length ? tiebreakers : DEFAULT_TIEBREAKERS} />
      </Card>

      <Card title="Match format">
        <Segmented
          name="set_format"
          label="Sets"
          defaultValue={league.set_format}
          options={[
            { value: "fixed", label: "Fixed sets", hint: "Every set is played and counts." },
            { value: "best_of", label: "Best of", hint: "Play until one team has won a majority. Use an odd number." },
          ]}
        />
        <Field label="Sets per match">
          <Stepper name="sets_per_match" label="Sets per match" min={1} max={9} defaultValue={league.sets_per_match} />
        </Field>
      </Card>

      <Card title="Volleyball scoring">
        <p className="-mt-2 text-sm text-neutral-500">Used only to flag odd scores. A ref can still save one on purpose.</p>
        <Field label="Set to">
          <Stepper name="set_to" label="Set to" min={1} max={50} defaultValue={league.set_to} />
        </Field>
        <Field label="Last set to" hint="Leave blank to use the same score.">
          <Input
            name="last_set_to"
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            defaultValue={league.last_set_to ?? ""}
            placeholder="15"
          />
        </Field>
        <Field label="Win by">
          <Stepper name="win_by" label="Win by" min={1} max={5} defaultValue={league.win_by} />
        </Field>
      </Card>
    </AutoSaveForm>
  );
}
