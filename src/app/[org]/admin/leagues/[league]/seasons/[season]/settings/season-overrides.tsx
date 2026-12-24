"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { AutoSaveForm } from "@/components/form";
import { ToggleCard } from "@/components/toggle-card";
import { Card, Switch } from "@/components/ui";
import { entryLabel, type ScoreRole } from "@/lib/games/scorecard";
import { effectiveScorecards, type PlayoffRefs, type RefCards, type SendBy } from "@/lib/games/scorecard-send";
import { columnLabel, sportOf, standingsColumns, tiebreakerLabel, tiebreakersFor } from "@/lib/games/sports";
import type { Tiebreaker } from "@/lib/games/standings";
import type { FormState, League } from "@/lib/types";
import { MatchFormat } from "../../../settings/match-format";
import { ScorecardFields } from "../../../settings/scorecard-fields";
import { ColumnEditor, TiebreakerEditor } from "../../../settings/tiebreaker-editor";
import { saveSeasonOverrides } from "./actions";
import { ScorecardSending } from "./scorecard-sending";

type Season = {
  score_entry: ScoreRole[] | null;
  scorecard_lead: number | null;
  scorecard_remind: number | null;
  scorecard_refs: RefCards | null;
  scorecard_playoffs: PlayoffRefs | null;
  scorecard_days: number | null;
  scorecard_channel: SendBy | null;
  scorecards_auto: boolean;
  show_captains: boolean;
  tiebreakers: string[] | null;
  standings_columns: string[] | null;
  set_format: "fixed" | "best_of" | null;
  sets_per_match: number | null;
};

/** "Captains, 15 min before, reminded after 18 h, by text, links work 7 days" */
function scorecardLabel(league: League) {
  const s = effectiveScorecards(league);
  const when = s.lead === 0 ? "at the first game" : `${s.lead >= 60 ? `${s.lead / 60} h` : `${s.lead} min`} before`;
  const how = s.channel === "both" ? "text and email" : s.channel;
  return `${entryLabel(s.entry)}, ${when}, reminded after ${s.remind} h, by ${how}, links work ${s.days} day${s.days === 1 ? "" : "s"}`;
}

/** One league setting this season can change: shows the league's value until changed, with a way back. */
function Override({
  name,
  title,
  leagueValue,
  on,
  setOn,
  children,
  footer,
  toggle,
}: {
  name: string;
  title: string;
  leagueValue: string;
  on: boolean;
  setOn: (on: boolean) => void;
  children: ReactNode;
  /** Shown in the card either way */
  footer?: ReactNode;
  /** The card has an on/off switch by its title */
  toggle?: Omit<ComponentProps<typeof ToggleCard>, "title" | "children">;
}) {
  // Changing either way submits the form (a hidden input says whether this one is overridden)
  const submit = (e: { currentTarget: HTMLElement }) => {
    const form = e.currentTarget.closest("form");
    setTimeout(() => form?.requestSubmit(), 50);
  };
  const link = "text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400";
  const body = (
    <>
      <input type="hidden" name={`o_${name}`} value={on ? "1" : ""} />
      {on ? (
        <>
          {children}
          <button
            type="button"
            className={link}
            onClick={(e) => {
              setOn(false);
              submit(e);
            }}
          >
            Same as the league
          </button>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-sm">
            <span className="font-medium">Same as the league</span>
            <span className="text-neutral-500"> · {leagueValue}</span>
          </p>
          <button
            type="button"
            className={link}
            onClick={(e) => {
              setOn(true);
              submit(e);
            }}
          >
            Change for this season
          </button>
        </div>
      )}
      {footer}
    </>
  );
  return toggle ? (
    <ToggleCard title={title} {...toggle}>
      {body}
    </ToggleCard>
  ) : (
    <Card title={title}>{body}</Card>
  );
}

/** Scorecards, standings and match format for one season, each overriding the league's until set back. */
export function SeasonOverrides({
  seasonId,
  league,
  season,
  archived,
  template,
  next,
  textsOff,
}: {
  seasonId: string;
  league: League;
  season: Season;
  archived: boolean;
  /** A season template sends nothing */
  template?: boolean;
  next: { next: string; now: string | null };
  textsOff: string | null;
}) {
  const sport = sportOf(league.sport);
  const allowed = tiebreakersFor(sport) as string[];
  const clean = (t: string[] | null) => (t ?? []).filter((x): x is Tiebreaker => allowed.includes(x));
  const leagueTies = clean(league.tiebreakers).length ? clean(league.tiebreakers) : sport.tiebreakers;
  const saved = {
    scores: [
      season.score_entry,
      season.scorecard_lead,
      season.scorecard_remind,
      season.scorecard_refs,
      season.scorecard_playoffs,
      season.scorecard_days,
      season.scorecard_channel,
    ].some((v) => v != null),
    ties: season.tiebreakers !== null,
    columns: season.standings_columns !== null,
    format: season.set_format !== null || season.sets_per_match !== null,
  };
  const [on, setOn] = useState(saved);
  const set = (k: keyof typeof on) => (v: boolean) => setOn((o) => ({ ...o, [k]: v }));
  const leagueColumns = standingsColumns(sport, null, league.standings_columns);
  const isSets = sport.scoring === "sets";
  const word = sport.set.toLowerCase();
  const formatText = (kind: string, n: number) => (kind === "best_of" ? `Best of ${n}` : `${n} ${word}${n === 1 ? "" : "s"}, all count`);

  async function action(_: FormState, fd: FormData): Promise<FormState> {
    const patch: Record<string, unknown> = {
      score_entry: fd.get("o_scores") ? fd.getAll("score_entry") : null,
      scorecard_lead: fd.get("o_scores") ? Number(fd.get("scorecard_lead")) : null,
      scorecard_remind: fd.get("o_scores") ? Number(fd.get("scorecard_remind")) : null,
      scorecard_refs: fd.get("o_scores") ? fd.get("scorecard_refs") : null,
      scorecard_playoffs: fd.get("o_scores") ? fd.get("scorecard_playoffs") : null,
      scorecard_days: fd.get("o_scores") ? Number(fd.get("scorecard_days")) : null,
      scorecard_channel: fd.get("o_scores") ? fd.get("scorecard_channel") : null,
      scorecards_auto: fd.get("scorecards_auto") === "on",
      show_captains: fd.get("show_captains") === "on",
      tiebreakers: fd.get("o_ties") ? fd.getAll("tiebreakers") : null,
      standings_columns: fd.get("o_columns") ? fd.getAll("standings_columns") : null,
    };
    if (isSets) {
      patch.set_format = fd.get("o_format") ? fd.get("set_format") : null;
      patch.sets_per_match = fd.get("o_format") ? Number(fd.get("sets_per_match")) : null;
    }
    const r = await saveSeasonOverrides(seasonId, patch, fd.get("confirmed"));
    return r.error || r.confirm ? r : { message: "Saved." };
  }

  const kind = season.set_format ?? league.set_format;
  const sets = season.sets_per_match ?? league.sets_per_match;
  return (
    <AutoSaveForm action={action} className="space-y-6" onUndo={() => setOn(saved)}>
      <p className="text-sm text-neutral-500">
        Each setting follows the league until you change it here. &ldquo;Same as the league&rdquo; goes back.
      </p>
      <Card title="Public schedule">
        <Switch
          name="show_captains"
          label="Show captains' names"
          hint="First names, under each team's name on the schedule. A last initial is added when two captains share a first name."
          defaultChecked={season.show_captains}
        />
      </Card>
      <Override
        name="scores"
        title="Scorecards"
        leagueValue={scorecardLabel(league)}
        on={on.scores}
        setOn={set("scores")}
        toggle={{
          name: "scorecards_auto",
          hint: "Sent automatically before each game. Emails about a score someone entered go out either way.",
          defaultOn: season.scorecards_auto,
          disabled: archived,
        }}
        footer={template ? undefined : <ScorecardSending seasonId={seasonId} {...next} />}
      >
        <ScorecardFields refs={league.has_refs !== false} defaultValue={effectiveScorecards(league, season)} textsOff={textsOff} />
      </Override>
      <Override
        name="ties"
        title="Standings"
        leagueValue={leagueTies.map((t) => tiebreakerLabel(t, sport)).join(", ")}
        on={on.ties}
        setOn={set("ties")}
      >
        <TiebreakerEditor
          key={sport.key}
          sport={sport.key}
          defaultValue={clean(season.tiebreakers).length ? clean(season.tiebreakers) : leagueTies}
        />
      </Override>
      <Override
        name="columns"
        title="Standings columns"
        leagueValue={leagueColumns.map((c) => columnLabel(c, sport).label).join(", ")}
        on={on.columns}
        setOn={set("columns")}
      >
        <ColumnEditor key={sport.key} sport={sport.key} defaultValue={standingsColumns(sport, season.standings_columns, leagueColumns)} />
      </Override>
      {isSets && (
        <Override
          name="format"
          title="Regular season match format"
          leagueValue={formatText(league.set_format, league.sets_per_match)}
          on={on.format}
          setOn={set("format")}
        >
          <MatchFormat key={sport.key} set={sport.set} kind={kind === "best_of" ? "best_of" : "fixed"} sets={sets} />
        </Override>
      )}
    </AutoSaveForm>
  );
}
