import { AutoSaveForm } from "@/components/form";
import { ToggleCard } from "@/components/toggle-card";
import { Card, Field, Input, Select, Switch } from "@/components/ui";
import { AddressForm } from "@/components/web-address";
import { effectiveScorecards } from "@/lib/games/scorecard-send";
import { SPORTS, sportOf, standingsColumns, tiebreakersFor } from "@/lib/games/sports";
import type { Tiebreaker } from "@/lib/games/standings";
import type { FormState, League, Organization } from "@/lib/types";
import { saveLeagueAddress } from "../actions";
import { MatchFormat } from "./match-format";
import { ScorecardFields } from "./scorecard-fields";
import { ColumnEditor, TiebreakerEditor } from "./tiebreaker-editor";

export const TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona (no daylight saving)"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const;

/** `org`: the league's organization; none for a league template, which has no name or address here. */
export function LeagueSettings({
  league,
  org,
  textsOff,
  action,
}: {
  league: League;
  org?: Organization;
  textsOff: string | null;
  action: (state: FormState, fd: FormData) => Promise<FormState>;
}) {
  const refs = league.has_refs !== false;
  const sport = sportOf(league.sport);
  const allowed = tiebreakersFor(sport);
  const picked = (league.tiebreakers ?? []).filter((t): t is Tiebreaker => (allowed as string[]).includes(t));
  const zone = TIME_ZONES.some(([v]) => v === league.timezone) ? league.timezone : "America/New_York";
  return (
    <AutoSaveForm action={action} className="space-y-6">
      <Card title="League settings">
        <Field label="Sport" hint="Changing it resets the tiebreakers, standings columns and match format to that sport's.">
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
        {/* With one league, all three are the organization's */}
        {org?.multiple_leagues && (
          <>
            <Field label="League name">
              <Input name="name" defaultValue={league.name} required />
            </Field>
            <AddressForm key={league.slug} action={saveLeagueAddress.bind(null, league.id)} base={`/${org.slug}`} slug={league.slug} />
            <Field label="League homepage (optional)" hint="Your league's own website. Shown on the league page.">
              <Input
                name="homepage_url"
                inputMode="url"
                autoCapitalize="none"
                defaultValue={league.homepage_url ?? ""}
                placeholder="https://yourleague.com"
              />
            </Field>
          </>
        )}
        <Field label="Max number of teams" hint="Playoff brackets offer up to this many seeds. Leave empty if it changes each season.">
          <Input name="team_count" type="number" inputMode="numeric" min={2} max={64} defaultValue={league.team_count ?? ""} />
        </Field>
        <input type="hidden" name="asks_refs" value="1" />
        <Switch
          name="has_refs"
          label="This league has refs"
          hint="Off hides the Referees screens and every ref choice, in the league and its seasons."
          defaultChecked={refs}
        />
      </Card>

      <ToggleCard
        title="Scorecards"
        hint="Sent automatically before each game. Each season can override this."
        name="scorecards_auto"
        defaultOn={!!league.scorecards_auto}
      >
        <ScorecardFields key={String(refs)} defaultValue={effectiveScorecards(league)} textsOff={textsOff} refs={refs} />
      </ToggleCard>

      <Card title="Standings">
        <TiebreakerEditor key={sport.key} sport={sport.key} defaultValue={picked.length ? picked : sport.tiebreakers} />
        <ColumnEditor key={`c-${sport.key}`} sport={sport.key} defaultValue={standingsColumns(sport, null, league.standings_columns)} />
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
          <Card title="Scores">
            <Switch
              key={sport.key}
              name="period_scores"
              label={`Score by ${sport.period!.word.toLowerCase()}`}
              hint={`Each match page can show the score of every ${sport.period!.word.toLowerCase()}. The schedule keeps just the final score.`}
              defaultChecked={!!league.period_scores}
            />
          </Card>
        </>
      )}
    </AutoSaveForm>
  );
}
