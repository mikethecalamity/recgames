"use client";

import { useState } from "react";
import { FileBox } from "@/components/file-box";
import { Card, Field, Select } from "@/components/ui";
import { exampleScheduleCsv } from "@/lib/games/schedule-import";
import { loadCsv, type LoadAnswers } from "@/lib/games/schedule-load";
import type { Game, Setup } from "@/lib/games/season-build";
import type { Sport } from "@/lib/games/sports";
import type { Question } from "@/lib/season-import";

const btn = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";
const amber = "text-amber-700 dark:text-amber-400";
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ImportCard({
  setup,
  sport,
  replaces,
  links,
  onLoad,
  onClose,
}: {
  setup: Setup;
  sport: Sport;
  /** Games on the page now */
  replaces: number;
  links: Record<"teams" | "venues" | "settings", string>;
  onLoad: (games: Game[]) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [answers, setAnswers] = useState<LoadAnswers>({});
  const [without, setWithout] = useState(false);
  const tooBig = text.length > 250_000;
  const plan = text.trim() && !tooBig ? loadCsv(setup, text, sport, answers) : null;

  const questions = (title: string, field: "teams" | "places", list: Question[]) =>
    list.length > 0 && (
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {list.map((q) => (
          <Field key={q.key} label={`${q.label} in your file is`}>
            <Select
              value={q.choice ?? ""}
              onChange={(e) => {
                setAnswers({ ...answers, [field]: { ...answers[field], [q.key]: e.target.value } });
                setWithout(false);
              }}
            >
              {!q.choice && <option value="">Pick one</option>}
              {q.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        ))}
      </div>
    );
  const missing = (what: string, list: string[], page: "teams" | "venues" | "settings", where: string) =>
    !!list.length && (
      <li>
        {what} this season doesn&apos;t have: {list.slice(0, 8).join(", ")}
        {list.length > 8 && ` and ${list.length - 8} more`}.{" "}
        <a href={links[page]} className="font-medium underline">
          {where}
        </a>
      </li>
    );

  return (
    <Card title="Import a schedule">
      <FileBox
        label="Schedule (CSV)"
        hint="One row per game: Date, Time, Venue, Home, Away. This page's own export works too."
        example={exampleScheduleCsv(sport.scoring)}
        exampleName="schedule-example.csv"
        value={text}
        onChange={(v) => {
          setText(v);
          setAnswers({});
          setWithout(false);
        }}
      />
      {tooBig && <p className={`text-sm ${amber}`}>That file is too big: 250 KB at most.</p>}
      {plan && (
        <>
          {plan.needsOrder && (
            <Field label={`Is ${plan.needsOrder} month first or day first?`}>
              <Select value="" onChange={(e) => setAnswers({ ...answers, dayFirst: e.target.value === "day" })}>
                <option value="">Pick one</option>
                <option value="month">Month first</option>
                <option value="day">Day first</option>
              </Select>
            </Field>
          )}
          {plan.columns && <p className={`text-sm ${amber}`}>No header row, so the columns were read as: {plan.columns}.</p>}
          {plan.errors.length > 0 && (
            <ul className="space-y-1 text-sm text-red-600 dark:text-red-400">
              {plan.errors.slice(0, 12).map((e, i) => (
                <li key={i}>
                  Line {e.line}: {e.message}
                </li>
              ))}
              {plan.errors.length > 12 && <li>And {plan.errors.length - 12} more.</li>}
            </ul>
          )}
          {questions("Teams", "teams", plan.teams)}
          {questions("Venues", "places", plan.places)}
          <ul className={`space-y-1 text-sm ${amber}`}>
            {missing("Teams", plan.missing.teams, "teams", "Teams")}
            {missing("Dates", plan.missing.dates, "settings", "Season settings")}
            {missing("Times", plan.missing.times, "venues", "Venues")}
            {missing("Venues", plan.missing.courts, "venues", "Venues")}
          </ul>
          {plan.playoffs > 0 && <p className="text-sm text-neutral-500">{count(plan.playoffs, "playoff game")} left out.</p>}
          {plan.scored > 0 && (
            <p className="text-sm text-neutral-500">
              {count(plan.scored, "game")} with a score, a status or marked an exhibition: loaded without it.
            </p>
          )}
          {plan.unplaced > 0 && (
            <label className={`flex items-center gap-2 text-sm ${amber}`}>
              <input type="checkbox" checked={without} onChange={(e) => setWithout(e.target.checked)} />
              {count(plan.unplaced, "game")} can&apos;t be placed. Go on without {plan.unplaced === 1 ? "it" : "them"}.
            </label>
          )}
          {replaces > 0 && plan.ready && (
            <p className={`text-sm ${amber}`}>This replaces the {count(replaces, "game")} on the page. Nothing is saved until you save.</p>
          )}
        </>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          disabled={!plan?.ready || !plan.games.length || (plan.unplaced > 0 && !without)}
          onClick={() => onLoad(plan!.games)}
          className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}
        >
          {replaces ? "Replace with" : "Load"} {count(plan?.games.length ?? 0, "game")}
        </button>
        <button type="button" onClick={onClose} className={`${btn} border border-neutral-300 dark:border-neutral-700`}>
          Cancel
        </button>
      </div>
    </Card>
  );
}
