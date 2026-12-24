"use client";

import { useState, useTransition } from "react";
import { FileBox } from "@/components/file-box";
import { StartOptions } from "@/components/start-options";
import { Card, Field, Input, Select } from "@/components/ui";
import { ROLES, type Role } from "@/lib/games/schedule-import";
import type { Scoring } from "@/lib/games/sports";
import { freeSlug, type Answers, type Question } from "@/lib/season-import";
import { slugify } from "@/lib/slug";
import { dateRange } from "../format";
import { matchedByName, MatchRow, playerOptions } from "../match-row";
import { ImportPreview } from "./preview";
import { importSeason, previewImport, type Files, type Preview } from "./actions";
import { clock } from "@/lib/games/dates";

const button = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";
const primary = `${button} bg-emerald-600 text-white hover:bg-emerald-700`;
const secondary = `${button} border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800`;
const link = "font-medium text-emerald-700 hover:underline dark:text-emerald-400";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ImportSeason({
  leagueId,
  starts,
  scoring,
  playoffsHref,
  addressBase,
  scheduleExample,
  teamsExample,
}: {
  leagueId: string;
  /** What it can start from */
  starts: { id: string; name: string; group: string }[];
  scoring: Scoring;
  playoffsHref: string;
  addressBase: string;
  scheduleExample: string;
  teamsExample: string;
}) {
  const [files, setFiles] = useState<Files>({ schedule: "", teams: "" });
  const [answers, setAnswers] = useState<Answers>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState<string | null>(null); // null = still the suggestion
  const [slug, setSlug] = useState("");
  const [review, setReview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const seasonName = name ?? preview?.suggestedName ?? "";
  const address = slugify(slug || seasonName);
  const taken = !!preview && preview.takenSlugs.includes(address);
  const reused = preview?.oldSlugs.find((o) => o.slug === address);

  // A changed file has different lines and names, so earlier answers no longer fit
  const change = (next: Partial<Files>) => {
    setFiles({ ...files, ...next });
    setAnswers({ from: answers.from });
    setPreview(null);
    setReview(false);
  };

  const call = (work: () => Promise<void>) =>
    start(async () => {
      setError(null);
      try {
        await work();
      } catch (e) {
        // A redirect after a good import isn't a failure
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setError("Couldn't reach the server. Check your connection, then try again.");
      }
    });

  // The action's own limit, checked here too: a bigger request is refused before the action can say why
  const tooBig = () => [files.schedule, files.teams].some((f) => new TextEncoder().encode(f).length > 250_000);
  const read = (given: Answers) =>
    call(async () => {
      if (tooBig()) return setError("That file is too big: 250 KB at most. Split the season, or drop columns you don't need.");
      const r = await previewImport(leagueId, files, given);
      if ("error" in r) {
        setPreview(null); // it was made from the earlier answers
        return setError(r.error);
      }
      setPreview(r);
    });

  const answer = (next: Answers) => {
    setAnswers(next);
    setReview(false);
    read(next);
  };

  const save = () => {
    if (reused && !confirm(`Old links to "${address}" still open ${reused.name}. Use it for this season instead?`)) return;
    call(async () => {
      const r = await importSeason(leagueId, files, answers, { name: seasonName, slug });
      if (r?.error) setError(r.error);
    });
  };

  return (
    <div className={`mx-auto space-y-6 ${review ? "" : "max-w-2xl"}`}>
      <Card title="Your files">
        <FileBox
          label="Schedule and scores (CSV)"
          hint={
            <>
              One row per game: Date, Time, Venue, Type, Home, Away, Status, then{" "}
              {scoring === "sets" ? 'one column per set holding "17-25" (home first)' : "Home score, Away score"}. A file without a header
              row works too. Type &quot;Match&quot; is the regular season, &quot;Exhibition&quot; doesn&apos;t count in the standings, and a
              bracket&apos;s name is a playoff game. Games without scores are still to play. A forfeit is Status &quot;Home forfeit&quot; or
              &quot;Away forfeit&quot; (the side that forfeited).
            </>
          }
          example={scheduleExample}
          exampleName="schedule-example.csv"
          value={files.schedule}
          onChange={(schedule) => change({ schedule })}
        />
        <FileBox
          label="Teams and rosters (CSV, optional)"
          hint="One row per player: Team, Division (if you have them), First name, Last name, Captain. Without it, the teams come from the schedule."
          example={teamsExample}
          exampleName="teams-example.csv"
          value={files.teams}
          onChange={(teams) => change({ teams })}
        />
        {starts.length > 0 && (
          <Field
            label="Start from"
            hint="A season's standings rules, scorecards and playoff brackets are used. The file still sets the teams, games, dates, venues and times."
          >
            <Select
              value={answers.from ?? ""}
              disabled={pending}
              onChange={(e) => {
                // Other brackets have other questions
                const next = { ...answers, from: e.target.value || undefined, brackets: {} };
                if (preview) answer(next);
                else setAnswers(next);
              }}
            >
              <option value="">League settings</option>
              <StartOptions starts={starts} />
            </Select>
          </Field>
        )}
        <button type="button" disabled={pending || !files.schedule.trim()} onClick={() => read(answers)} className={primary}>
          {pending && !preview ? "Reading…" : "Read the files"}
        </button>
      </Card>

      {preview && (
        <>
          <Issues list={preview.errors} tone="text-red-600 dark:text-red-400" />
          {!review && <Issues list={preview.warnings} tone="text-amber-700 dark:text-amber-400" />}
        </>
      )}

      {preview?.columns && !review && (
        <Card title="Your columns">
          <p className="text-sm text-neutral-500">The file has no header row, so check what each column was taken to be.</p>
          {preview.columns.map((c) => (
            <label key={c.index} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                Column {c.index + 1} <span className="text-neutral-500">{c.sample}</span>
              </span>
              <Select
                value={c.role}
                disabled={pending}
                className="!w-auto max-w-full !py-1 !text-sm"
                onChange={(e) => answer({ ...answers, columns: { ...answers.columns, [c.index]: e.target.value } })}
              >
                {(Object.keys(ROLES) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLES[r]}
                  </option>
                ))}
              </Select>
            </label>
          ))}
        </Card>
      )}

      {preview?.needsOrder && (
        <Card title="Which way are the dates?">
          <p className="text-sm">
            Is {preview.needsOrder} {orderChoices(preview.needsOrder)[0]} or {orderChoices(preview.needsOrder)[1]}?
          </p>
          <div className="flex flex-wrap gap-3">
            {orderChoices(preview.needsOrder).map((label, i) => (
              <button
                key={label}
                type="button"
                disabled={pending}
                onClick={() => answer({ ...answers, dayFirst: i === 1 })}
                className={secondary}
              >
                {label}
              </button>
            ))}
          </div>
        </Card>
      )}

      {preview?.needsYear && (
        <Card title="Which year?">
          <Field label="Year the season starts" hint="Some dates in the schedule have no year.">
            <Input
              type="number"
              min={2000}
              max={2100}
              defaultValue={answers.year}
              onBlur={(e) => e.target.value && answer({ ...answers, year: Number(e.target.value) })}
            />
          </Field>
        </Card>
      )}

      {preview && !review && preview.counts.games > 0 && (
        <Card title="Check the details">
          <Field label="Season name">
            <Input value={seasonName} maxLength={100} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Address (optional)" hint={`${addressBase}${address}`}>
            <Input value={slug} maxLength={100} autoCapitalize="none" spellCheck={false} onChange={(e) => setSlug(e.target.value)} />
          </Field>

          {scoring === "sets" && (
            <Field label="Match format" hint="Worked out from the scores.">
              <span className="flex gap-2">
                <Select
                  value={preview.format.kind}
                  disabled={pending}
                  onChange={(e) =>
                    answer({
                      ...answers,
                      format: {
                        kind: e.target.value as "fixed" | "best_of",
                        sets: e.target.value === "best_of" ? preview.format.sets | 1 : preview.format.sets,
                      },
                    })
                  }
                >
                  <option value="fixed">Every set counts</option>
                  <option value="best_of">Best of</option>
                </Select>
                <Select
                  value={preview.format.sets}
                  disabled={pending}
                  aria-label="Number of sets"
                  onChange={(e) => answer({ ...answers, format: { kind: preview.format.kind, sets: Number(e.target.value) } })}
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9]
                    .filter((n) => preview.format.kind === "fixed" || n % 2)
                    .map((n) => (
                      <option key={n} value={n}>
                        {plural(n, "set")}
                      </option>
                    ))}
                </Select>
              </span>
            </Field>
          )}

          <Questions
            title="About the file"
            list={preview.fileQuestions}
            disabled={pending}
            onAnswer={(k, v) =>
              answer(k === "short" ? { ...answers, short: v } : { ...answers, types: { ...answers.types, [k.slice(5)]: v } })
            }
          />
          <Questions
            title="Playoffs"
            list={preview.playoffs.questions}
            disabled={pending}
            onAnswer={(k, v) => answer({ ...answers, brackets: { ...answers.brackets, [k]: v } })}
          />
          <Questions
            title="Same team?"
            list={preview.teamQuestions}
            disabled={pending}
            onAnswer={(k, v) => answer({ ...answers, teams: { ...answers.teams, [k]: v } })}
          />
          <Questions
            title="Same venue?"
            list={preview.venueQuestions}
            disabled={pending}
            // Another venue has other courts, so they're matched again
            onAnswer={(k, v) => answer({ ...answers, venues: { ...answers.venues, [k]: v }, courts: {} })}
          />
          {preview.venueQuestions
            .filter((q) => q.choice === "new" && q.key)
            .map((q) => (
              <Field key={q.key} label={`Street address of ${q.label} (optional)`}>
                <Input
                  maxLength={200}
                  defaultValue={answers.addresses?.[q.key]}
                  onChange={(e) => setAnswers((a) => ({ ...a, addresses: { ...a.addresses, [q.key]: e.target.value } }))}
                />
              </Field>
            ))}
          {preview.needsVenueName && (
            <Field label="Venue name" hint="The schedule says which court or field, but not where.">
              <Input
                maxLength={100}
                defaultValue={answers.venueName}
                onBlur={(e) => e.target.value.trim() && answer({ ...answers, venueName: e.target.value })}
              />
            </Field>
          )}
          <Questions
            title="Places to play"
            list={preview.courtQuestions}
            disabled={pending}
            onAnswer={(k, v) => answer({ ...answers, courts: { ...answers.courts, [k]: v } })}
          />

          <SamePeople
            teams={preview.teams}
            disabled={pending}
            onAnswer={(line, v) => answer({ ...answers, players: { ...answers.players, [line]: v } })}
          />

          <Missing names={preview.playoffs.missing} href={playoffsHref} season={starts.find((x) => x.id === answers.from)?.name} />
          {preview.blocked && <p className="text-sm text-red-600 dark:text-red-400">{preview.blocked}</p>}
          <button
            type="button"
            disabled={pending || !preview.ready || !!preview.blocked || !seasonName.trim()}
            onClick={() => setReview(true)}
            className={primary}
          >
            Review
          </button>
        </Card>
      )}

      {preview && review && preview.view && <ImportPreview view={preview.view} />}

      {preview && review && (
        <Card title={`Review: ${seasonName}`}>
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            {[
              ["Dates", dateRange(preview.startsOn, preview.endsOn)],
              ["Plays", `${preview.weekdays.map((d) => DAYS[d]).join(", ")}, ${plural(preview.weeks, "week")}`],
              ["Times", preview.times.map(clock).join(", ")],
              ["Places", preview.placeNames.join("; ") || "None in the file"],
              ["New venues", preview.newPlaces.join("; ") || "None"],
              [
                "Format",
                scoring === "score"
                  ? "One score a game"
                  : preview.format.kind === "fixed"
                    ? `${plural(preview.format.sets, "set")}, every set counts`
                    : `Best of ${preview.format.sets}`,
              ],
              [
                "Teams",
                `${preview.teams.length}${preview.counts.players ? `, ${plural(preview.counts.players, "player")} (${preview.counts.newPlayers} new)` : ""}`,
              ],
              ["Games", `${preview.counts.games} on ${plural(preview.counts.nights, "night")}, ${preview.counts.results} with results`],
              ["Playoff results", String(preview.counts.playoffResults)],
            ].map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="text-neutral-500">{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {taken && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              You already have something at {addressBase}
              {address}.{" "}
              <button type="button" className={link} onClick={() => setSlug(freeSlug(address, preview.takenSlugs))}>
                Use {freeSlug(address, preview.takenSlugs)} instead
              </button>
            </p>
          )}
          {!taken && reused && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              You&apos;ve used &quot;{address}&quot; before, and old links to it still open {reused.name}. They&apos;d open this season
              instead.
            </p>
          )}
          {preview.formatDiffers && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              These matches aren&apos;t in the usual format. They&apos;re saved as played; your settings stay as they are.
            </p>
          )}
          {preview.winnerOnly > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Only the winner is known for {plural(preview.winnerOnly, "playoff game")}.
            </p>
          )}
          {preview.ended && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              This season has ended, so it goes to Past seasons.
              {preview.unscored > 0 && ` ${plural(preview.unscored, "game")} ${preview.unscored === 1 ? "has" : "have"} no score.`}
            </p>
          )}
          {!preview.ended && preview.unscored > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              {plural(preview.unscored, "past game")} {preview.unscored === 1 ? "has" : "have"} no score.
            </p>
          )}
          {preview.columns && (
            <p className="text-sm">
              <span className="text-neutral-500">Columns: </span>
              {preview.columns.map((c) => `${c.index + 1} ${ROLES[c.role]}`).join(" · ")}. Back to change one.
            </p>
          )}
          <Missing names={preview.playoffs.missing} href={playoffsHref} season={starts.find((x) => x.id === answers.from)?.name} />
          {preview.playoffs.summary.length > 0 && (
            <p className="text-sm text-neutral-500">
              {preview.playoffs.seeding === "games"
                ? "Seeds were worked out from the games, not the standings."
                : "Seeds come from the standings of these games."}
            </p>
          )}
          {/* By division when the file has them */}
          {[...Map.groupBy(preview.teams, (t) => t.division)].map(([division, list]) => (
            <p key={division ?? ""} className="text-sm">
              <span className="text-neutral-500">{division ?? (preview.teams.some((t) => t.division) ? "No division" : "Teams")}: </span>
              {list.map((t) => t.name).join(", ")}
            </p>
          ))}
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" disabled={pending} onClick={() => setReview(false)} className={secondary}>
              Back
            </button>
            <button type="button" disabled={pending || !preview.ready || !!preview.blocked || taken} onClick={save} className={primary}>
              {pending ? "Working…" : "Import season"}
            </button>
          </div>
        </Card>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

/** "05/01/2027" → ["May 1", "January 5"]: month first, then day first */
function orderChoices(raw: string): string[] {
  const [a, b] = raw.match(/\d+/g)!.map(Number);
  const name = (month: number, date: number) =>
    `${new Date(Date.UTC(2000, month - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} ${date}`;
  return [name(a, b), name(b, a)];
}

function Missing({ names, href, season }: { names: string[]; href: string; season?: string }) {
  if (!names.length) return null;
  return (
    <p className="text-sm text-amber-700 dark:text-amber-400">
      This file has playoff games, but {season ?? "the league"} has no bracket called {names.join(" or ")}. To include them,{" "}
      {season ? (
        "pick another season (or League settings) under Start from."
      ) : (
        <>
          set it up in{" "}
          <a href={href} target="_blank" rel="noreferrer" className="font-medium underline">
            Playoffs
          </a>{" "}
          first (opens in a new tab), then start this import again.
        </>
      )}{" "}
      Or carry on without it: the season is imported with no bracket for those games.
    </p>
  );
}

function Issues({ list, tone }: { list: { file: string; line: number; message: string }[]; tone: string }) {
  if (!list.length) return null;
  return (
    <ul className={`space-y-1 text-sm ${tone}`}>
      {list.map((m, i) => (
        <li key={i}>
          {m.file === "teams" ? "Teams" : "Schedule"} line {m.line}: {m.message}
        </li>
      ))}
    </ul>
  );
}

function Questions({
  title,
  list,
  disabled,
  onAnswer,
}: {
  title: string;
  list: Question[];
  disabled: boolean;
  onAnswer: (key: string, value: string) => void;
}) {
  if (!list.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">{title}</h3>
      <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
        {list.map((q) => (
          <MatchRow key={q.key} value={q.choice} ask="Choose…" options={q.options} disabled={disabled} onChange={(v) => onAnswer(q.key, v)}>
            {q.label || "No venue given"}
          </MatchRow>
        ))}
      </div>
    </div>
  );
}

/** Players who may already be in the organization. Exact names are matched already, so they're folded away. */
function SamePeople({
  teams,
  disabled,
  onAnswer,
}: {
  teams: Preview["teams"];
  disabled: boolean;
  onAnswer: (line: number, choice: string) => void;
}) {
  const people = teams.flatMap((t) => t.players.filter((p) => p.candidates.length).map((p) => ({ ...p, team: t.name })));
  const sure = people.filter(matchedByName);
  const ask = people.filter((p) => !matchedByName(p));
  const rows = (list: typeof people) => (
    <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
      {list.map((p) => (
        <MatchRow
          key={p.line}
          value={p.choice}
          ask="Same person?"
          options={playerOptions(p.candidates)}
          disabled={disabled}
          onChange={(v) => onAnswer(p.line, v)}
        >
          {p.first_name} {p.last_name} <span className="text-neutral-500">{p.team}</span>
        </MatchRow>
      ))}
    </div>
  );
  if (!people.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Same person?</h3>
      {rows(ask)}
      {sure.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-neutral-500">
            {plural(sure.length, "player")} matched to your players by name
          </summary>
          {rows(sure)}
        </details>
      )}
    </div>
  );
}
