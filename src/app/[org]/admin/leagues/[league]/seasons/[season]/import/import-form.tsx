"use client";

import { useState, useTransition } from "react";
import { Card, Select } from "@/components/ui";
import type { ImportAnswers, TeamImportPreview } from "@/lib/season-types";
import { importTeams, previewTeamImport } from "../../actions";

const EXAMPLE = `Team,First name,Last name,Captain,Division
Net Gains,Maya,Okafor,yes,Coed A
Net Gains,Leo,Brandt,,Coed A
Spike Lee,Priya,Nair,yes,Coed B
`;

const button = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";

export function ImportForm({ leagueId, seasonId }: { leagueId: string; seasonId: string }) {
  const [csv, setCsv] = useState("");
  const [answers, setAnswers] = useState<ImportAnswers>({});
  const [preview, setPreview] = useState<TeamImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);

  // A changed sheet has different lines, so earlier answers no longer fit
  const change = (text: string) => {
    setCsv(text);
    setPreview(null);
    setAnswers({});
  };
  const answer = (line: number, choice: string) => {
    const next = { ...answers, [line]: choice };
    setAnswers(next);
    run("preview", next); // checks again: the player picked may already be on a team
  };

  const run = (kind: "preview" | "import", given = answers) =>
    start(async () => {
      setBusy(kind);
      setError(null);
      try {
        if (kind === "preview") setPreview(await previewTeamImport(leagueId, seasonId, csv, given));
        else {
          const r = await importTeams(leagueId, seasonId, csv, given);
          if (r?.error) setError(r.error);
        }
      } catch (e) {
        // A redirect after a good import isn't a failure
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
        setError("Couldn't reach the server. Check your connection, then try again.");
      }
      setBusy(null);
    });

  return (
    <>
      <Card title="Your sheet">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          One row per player. Columns: <span className="font-medium">Team, First name, Last name, Captain, Division</span>. Only Team is
          needed. Players are linked to the ones you already have; anyone new is added without contact info for you to fill in.{" "}
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(EXAMPLE)}`}
            download="teams-example.csv"
            className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
          >
            Download an example
          </a>
        </p>
        <textarea
          value={csv}
          onChange={(e) => change(e.target.value)}
          rows={8}
          spellCheck={false}
          placeholder="Paste cells from your spreadsheet here"
          aria-label="Pasted sheet"
          className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-sm dark:border-neutral-700 dark:bg-neutral-900"
        />
        <div className="flex flex-wrap items-center gap-3">
          <label
            className={`${button} cursor-pointer border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800`}
          >
            Upload a .csv
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                change(await f.text());
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            disabled={pending || !csv.trim()}
            onClick={() => run("preview")}
            className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`}
          >
            {busy === "preview" ? "Checking…" : "Preview"}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </Card>

      {preview && (
        <Preview preview={preview} busy={busy === "import"} disabled={pending} onAnswer={answer} onImport={() => run("import")} />
      )}
    </>
  );
}

function Preview({
  preview,
  busy,
  disabled,
  onAnswer,
  onImport,
}: {
  preview: TeamImportPreview;
  busy: boolean;
  disabled: boolean;
  onAnswer: (line: number, choice: string) => void;
  onImport: () => void;
}) {
  const hasErrors = preview.errors.length > 0;
  const people = preview.teams.flatMap((t) => t.players);
  const open = people.filter((p) => !p.choice).length;
  const fresh = people.filter((p) => p.choice === "new").length;
  const issues = (list: { line: number; message: string }[], tone: string) =>
    list.length > 0 && (
      <ul className={`space-y-1 text-sm ${tone}`}>
        {list.map((m, i) => (
          <li key={i}>
            Line {m.line}: {m.message}
          </li>
        ))}
      </ul>
    );
  return (
    <div className="space-y-4">
      {issues(preview.errors, "text-red-600 dark:text-red-400")}
      {issues(preview.warnings, "text-amber-700 dark:text-amber-400")}
      {preview.teams.map((t) => (
        <section key={t.name} className="space-y-2 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
          <h3 className="font-semibold">
            {t.name}
            {t.division && <span className="ml-2 text-sm font-normal text-neutral-500">{t.division}</span>}
          </h3>
          <ul className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
            {t.players.map((p) => (
              <li key={p.line} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
                <span className="min-w-0 truncate">
                  {p.first_name} {p.last_name}
                  {p.captain && <span className="ml-2 text-xs text-amber-600 dark:text-amber-400">Captain</span>}
                </span>
                {p.candidates.length ? (
                  <Select
                    value={p.choice ?? ""}
                    disabled={disabled}
                    onChange={(e) => onAnswer(p.line, e.target.value)}
                    aria-label={`Who is ${p.first_name} ${p.last_name}?`}
                    className={`max-w-full !py-1 !text-sm ${p.choice ? "" : "!border-amber-500"}`}
                  >
                    {!p.choice && (
                      <option value="" disabled>
                        Same person?
                      </option>
                    )}
                    {p.candidates.map((c) => (
                      <option key={c.player_id} value={c.player_id}>
                        {c.name} ({c.reason})
                      </option>
                    ))}
                    <option value="new">New player</option>
                  </Select>
                ) : (
                  <span className="shrink-0 text-xs font-medium text-emerald-700 dark:text-emerald-400">New player</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">
          {hasErrors
            ? "Fix the lines above, then preview again."
            : open
              ? `Say who ${open === 1 ? "1 player is" : `${open} players are`} first.`
              : `${preview.teams.length} team${preview.teams.length === 1 ? "" : "s"} ready${fresh ? `, adding ${fresh} new player${fresh === 1 ? "" : "s"}` : ""}.`}
        </p>
        <button
          type="button"
          disabled={hasErrors || open > 0 || disabled || preview.teams.length === 0}
          onClick={onImport}
          className={`${button} bg-emerald-600 text-white hover:bg-emerald-700`}
        >
          {busy ? "Importing…" : "Import"}
        </button>
      </div>
    </div>
  );
}
