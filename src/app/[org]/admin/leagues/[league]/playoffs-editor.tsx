"use client";

import { useState } from "react";
import { AddButton, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";
import { Card, Field, Input, Select, Switch } from "@/components/ui";
import { parsePlayoffs, roundsOf, type PlayoffBracket, type PlayoffConfig, type SeedPick } from "@/lib/games/playoffs";
import type { MatchFormat } from "@/lib/games/sets";

type Result = { error?: string };
type Draft = PlayoffBracket & { uid: string; saved?: PlayoffBracket };
export interface EditorSport {
  scoring: "sets" | "score";
  /** "Set" or "Game" */
  set: string;
}

const link = "text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400";
const ordinal = (n: number) => {
  const r = n % 100;
  return `${n}${r >= 11 && r <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
};
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const encode = (p: SeedPick) =>
  p.kind === "seed" ? `s:${p.seed}` : p.kind === "team" ? `t:${p.team}` : `${p.kind === "championOf" ? "c" : "r"}:${p.bracket}`;
const decode = (v: string): SeedPick => {
  const [k, ...rest] = v.split(":");
  const x = rest.join(":");
  return k === "s"
    ? { kind: "seed", seed: Number(x) }
    : k === "t"
      ? { kind: "team", team: x }
      : { kind: k === "c" ? "championOf" : "runnerUpOf", bracket: x };
};
const fmtKey = (f: MatchFormat) => `${f.kind}:${f.sets}`;
const parseFmt = (v: string): MatchFormat => ({ kind: v.startsWith("best_of") ? "best_of" : "fixed", sets: Number(v.split(":")[1]) });
const dayLabel = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const strip = (d: Draft): PlayoffBracket => {
  const b: Partial<Draft> = { ...d };
  delete b.uid;
  delete b.saved;
  return b as PlayoffBracket;
};

let counter = 0;
const uid = () => `b${++counter}`;
const blank = (n: number): Draft => ({
  uid: uid(),
  key: "",
  name: `Bracket ${n}`,
  kind: "single",
  size: 4,
  thirdPlace: false,
  reset: false,
  perDivision: false,
  seeds: [1, 2, 3, 4].map((seed) => ({ kind: "seed", seed })),
  format: { all: { kind: "fixed", sets: 1 } },
  schedule: { dates: [], startTime: "18:00", minutesPerSet: 30 },
});

/** Seeds after a size change: keep the first picks, fill new rows with the lowest unused standings seed. */
function resize(seeds: SeedPick[], size: number): SeedPick[] {
  const out = seeds.slice(0, size);
  for (let n = 1; out.length < size; n++) if (!out.some((s) => s.kind === "seed" && s.seed === n)) out.push({ kind: "seed", seed: n });
  return out;
}

function FormatSelect({
  value,
  onChange,
  label,
  sport,
}: {
  value: MatchFormat;
  onChange: (f: MatchFormat) => void;
  label: string;
  sport: EditorSport;
}) {
  const word = sport.set.toLowerCase();
  const opts: [string, string][] =
    sport.scoring === "sets"
      ? [
          ["fixed:1", `One ${word}`],
          ["best_of:3", "Best of 3"],
          ["best_of:5", "Best of 5"],
          ["best_of:7", "Best of 7"],
          ["fixed:2", `2 ${word}s, all count`],
          ["fixed:3", `3 ${word}s, all count`],
        ]
      : [["fixed:1", `One ${word}`]];
  if (!opts.some(([v]) => v === fmtKey(value)))
    opts.push([fmtKey(value), `${value.kind === "best_of" ? "Best of" : "Fixed"} ${value.sets}`]);
  return (
    <Select aria-label={label} value={fmtKey(value)} onChange={(e) => onChange(parseFmt(e.target.value))} disabled={opts.length < 2}>
      {opts.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </Select>
  );
}

function BracketCard({
  d,
  others,
  teams,
  teamCount,
  sport,
  withSchedule,
  status,
  onChange,
  onSave,
  onDelete,
}: {
  d: Draft;
  others: { key: string; name: string }[];
  teams: { id: string; name: string }[];
  teamCount: number;
  sport: EditorSport;
  withSchedule: boolean;
  status: RowStatus;
  onChange: (b: Draft) => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [newDate, setNewDate] = useState("");
  // Keep per-round formats to rounds that still exist after a change
  const patch = (p: Partial<Draft>) => {
    const next = { ...d, ...p };
    if ("byRound" in next.format) {
      const valid = new Set(roundsOf(next.kind, next.size, next.reset, next.thirdPlace).map((r) => r.key));
      next.format = { byRound: Object.fromEntries(Object.entries(next.format.byRound).filter(([k]) => valid.has(k))) };
    }
    onChange(next);
  };
  const rounds = roundsOf(d.kind, d.size, d.reset, d.thirdPlace);
  const byRound = "byRound" in d.format ? d.format.byRound : null;
  const allFormat = "all" in d.format ? d.format.all : (Object.values(d.format.byRound)[0] ?? { kind: "fixed" as const, sets: 1 });
  const seedCount = Math.max(teamCount, d.size);
  const setDates = (dates: string[]) => patch({ schedule: { ...d.schedule, dates: [...dates].sort() } });

  return (
    <Card>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Field label="Name">
            <Input value={d.name} maxLength={60} autoComplete="off" onChange={(e) => patch({ name: e.target.value })} />
          </Field>
        </div>
        {confirm ? (
          <div className="mt-6 flex shrink-0 items-center gap-2 text-sm">
            <button type="button" onClick={onDelete} className="font-medium text-red-600 hover:underline dark:text-red-400">
              Delete
            </button>
            <button type="button" onClick={() => setConfirm(false)} className={link}>
              Keep
            </button>
          </div>
        ) : (
          <div className="mt-5 shrink-0">
            <TrashButton label={`Delete ${d.name || "bracket"}`} onClick={() => setConfirm(true)} />
          </div>
        )}
      </div>

      <div onChange={(e) => patch({ kind: (e.target as HTMLInputElement).value as "single" | "double" })}>
        <Segmented
          name={`kind-${d.uid}`}
          label="Type"
          defaultValue={d.kind}
          options={[
            { value: "single", label: "Single elimination", hint: "Lose once and you're out." },
            { value: "double", label: "Double elimination", hint: "Out after two losses." },
          ]}
        />
      </div>

      <div className="space-y-1.5">
        <p className="text-sm font-medium">Number of teams</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const size = Number(new FormData(e.currentTarget).get("size"));
            if (size >= 2 && size <= 32 && size !== d.size) patch({ size, seeds: resize(d.seeds, size) });
          }}
          onBlur={(e) => e.currentTarget.requestSubmit()}
        >
          <Stepper name="size" label="teams" min={2} max={32} defaultValue={d.size} />
        </form>
      </div>

      {d.kind === "double" ? (
        <Switch
          label="Reset game"
          hint="If the team from the losers' side wins the final, they play again."
          checked={d.reset}
          onChange={(e) => patch({ reset: e.target.checked })}
        />
      ) : (
        <Switch label="Third-place game" checked={d.thirdPlace} onChange={(e) => patch({ thirdPlace: e.target.checked })} />
      )}
      <Switch
        label="Each division gets its own bracket"
        checked={d.perDivision}
        onChange={(e) =>
          // A bracket per division can't name teams
          patch({
            perDivision: e.target.checked,
            seeds: e.target.checked
              ? resize(
                  d.seeds.filter((s) => s.kind !== "team"),
                  d.size,
                )
              : d.seeds,
          })
        }
      />

      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium">Seeds</legend>
        {d.seeds.map((s, i) => (
          <div key={i} className="flex items-center gap-3">
            <span className="w-6 shrink-0 text-right text-sm tabular-nums text-neutral-500">{i + 1}</span>
            <Select
              aria-label={`Seed ${i + 1}`}
              value={encode(s)}
              onChange={(e) => patch({ seeds: d.seeds.map((x, n) => (n === i ? decode(e.target.value) : x)) })}
            >
              <optgroup label="Standings">
                {Array.from({ length: seedCount }, (_, n) => (
                  <option key={n} value={`s:${n + 1}`}>
                    {ordinal(n + 1)} seed
                  </option>
                ))}
              </optgroup>
              {others.length > 0 && (
                <optgroup label="Other brackets">
                  {others.flatMap((o) => [
                    <option key={`c${o.key}`} value={`c:${o.key}`}>
                      {o.name} winner
                    </option>,
                    <option key={`r${o.key}`} value={`r:${o.key}`}>
                      {o.name} runner-up
                    </option>,
                  ])}
                </optgroup>
              )}
              {teams.length > 0 && !d.perDivision && (
                <optgroup label="Teams">
                  {teams.map((t) => (
                    <option key={t.id} value={`t:${t.id}`}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </div>
        ))}
      </fieldset>

      <div className="space-y-3">
        <div
          onChange={(e) => {
            const v = (e.target as HTMLInputElement).value;
            patch({ format: v === "all" ? { all: allFormat } : { byRound: Object.fromEntries(rounds.map((r) => [r.key, allFormat])) } });
          }}
        >
          <Segmented
            name={`fmt-${d.uid}`}
            label="Match format"
            defaultValue={byRound ? "round" : "all"}
            options={[
              { value: "all", label: "Same for every game" },
              { value: "round", label: "By round" },
            ]}
          />
        </div>
        {byRound ? (
          rounds.map((r) => (
            <Field key={r.key} label={r.name}>
              <FormatSelect
                label={r.name}
                sport={sport}
                value={byRound[r.key] ?? allFormat}
                onChange={(f) => patch({ format: { byRound: { ...byRound, [r.key]: f } } })}
              />
            </Field>
          ))
        ) : (
          <FormatSelect label="Match format" sport={sport} value={allFormat} onChange={(f) => patch({ format: { all: f } })} />
        )}
      </div>

      {withSchedule && (
        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm font-medium">When</legend>
          <div className="flex flex-wrap gap-2">
            {d.schedule.dates.map((x) => (
              <button
                key={x}
                type="button"
                aria-label={`Remove ${dayLabel(x)}`}
                onClick={() => setDates(d.schedule.dates.filter((y) => y !== x))}
                className="rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
              >
                {dayLabel(x)} ×
              </button>
            ))}
            {!d.schedule.dates.length && <p className="text-sm text-neutral-500">No dates yet.</p>}
          </div>
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="Add a date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
            <button
              type="button"
              disabled={!newDate || d.schedule.dates.includes(newDate)}
              onClick={() => {
                setDates([...d.schedule.dates, newDate]);
                setNewDate("");
              }}
              className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium hover:border-emerald-500 disabled:opacity-40 dark:border-neutral-700"
            >
              Add date
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start time">
              <Input
                type="time"
                value={d.schedule.startTime}
                onChange={(e) => patch({ schedule: { ...d.schedule, startTime: e.target.value } })}
              />
            </Field>
            <div className="space-y-1">
              <p className="text-sm font-medium">Minutes per {sport.set.toLowerCase()}</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  patch({ schedule: { ...d.schedule, minutesPerSet: Number(new FormData(e.currentTarget).get("minutes")) } });
                }}
                onBlur={(e) => e.currentTarget.requestSubmit()}
              >
                <Stepper name="minutes" label="minutes" min={1} max={120} defaultValue={d.schedule.minutesPerSet} />
              </form>
            </div>
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <StatusText status={status} />
        <button
          type="button"
          onClick={onSave}
          disabled={status.state === "saving"}
          className="ml-auto rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
        >
          {status.state === "saving" ? "Saving…" : "Save bracket"}
        </button>
      </div>
    </Card>
  );
}

/**
 * Brackets for a league (a template: no teams, no dates) or a season. Each bracket saves on its own: the whole saved
 * list is parsed and sent with that bracket changed. In a season, `leagueConfig` shows until the season changes it.
 */
export function PlayoffsEditor({
  initial,
  own: initialOwn = true,
  leagueConfig,
  teams = [],
  teamCount,
  sport,
  save,
}: {
  initial: PlayoffConfig;
  /** Season only: false = following the league */
  own?: boolean;
  leagueConfig?: PlayoffConfig;
  teams?: { id: string; name: string }[];
  teamCount: number;
  sport: EditorSport;
  save: (config: PlayoffConfig | null) => Promise<Result>;
}) {
  const season = leagueConfig !== undefined;
  const [own, setOwn] = useState(initialOwn);
  const [drafts, setDrafts] = useState<Draft[]>(() => initial.map((b) => ({ ...b, uid: uid(), saved: b })));
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const [top, setTop] = useState<RowStatus>({ state: "idle" });
  const mark = (id: string, s: RowStatus) => setStatus((o) => ({ ...o, [id]: s }));

  async function send(config: PlayoffConfig): Promise<string | null> {
    try {
      parsePlayoffs(config);
    } catch (e) {
      return (e as Error).message;
    }
    try {
      return (await save(config)).error ?? null;
    } catch {
      return "Couldn't reach the server. Check your connection and try again.";
    }
  }
  const savedOf = (list: Draft[], except?: string) => list.flatMap((x) => (x.uid !== except && x.saved ? [x.saved] : []));

  async function saveOne(d: Draft) {
    mark(d.uid, { state: "saving" });
    let key = d.saved?.key ?? d.key;
    if (!key) {
      const taken = new Set(drafts.map((x) => x.saved?.key ?? x.key));
      const base = slug(d.name) || "bracket";
      key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
    }
    const b = { ...strip(d), key, name: d.name.trim() };
    const config = drafts.flatMap((x) => (x.uid === d.uid ? [b] : x.saved ? [x.saved] : []));
    const error = await send(config);
    if (error) return mark(d.uid, { state: "error", error });
    setDrafts((l) => l.map((x) => (x.uid === d.uid ? { ...x, key, name: b.name, saved: b } : x)));
    mark(d.uid, { state: "saved" });
  }

  async function remove(d: Draft) {
    if (d.saved) {
      mark(d.uid, { state: "saving" });
      const error = await send(savedOf(drafts, d.uid));
      if (error) return mark(d.uid, { state: "error", error });
    }
    setDrafts((l) => l.filter((x) => x.uid !== d.uid));
  }

  async function backToLeague() {
    setTop({ state: "saving" });
    try {
      const r = await save(null);
      if (r.error) return setTop({ state: "error", error: r.error });
    } catch {
      return setTop({ state: "error", error: "Couldn't reach the server. Check your connection and try again." });
    }
    setDrafts([]);
    setOwn(false);
    setTop({ state: "idle" });
  }

  if (season && !own) {
    return (
      <Card title="Playoffs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-sm">
            <span className="font-medium">Same as the league</span>
            <span className="text-neutral-500"> · {leagueConfig.length ? leagueConfig.map((b) => b.name).join(" · ") : "no brackets"}</span>
          </p>
          <button
            type="button"
            className={link}
            onClick={() => {
              // Start from the league's brackets, unsaved until each is saved here (dates are picked per season)
              setDrafts(leagueConfig.map((b) => ({ ...b, uid: uid() })));
              setOwn(true);
            }}
          >
            Change for this season
          </button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {season ? (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={link} onClick={backToLeague} disabled={top.state === "saving"}>
            Same as the league
          </button>
          <StatusText status={top} />
        </div>
      ) : (
        <p className="text-sm text-neutral-500">Dates are picked per season. Each season starts with these brackets.</p>
      )}
      {drafts.map((d) => (
        <BracketCard
          key={d.uid}
          d={d}
          others={drafts.flatMap((x) => (x.uid !== d.uid && x.saved ? [{ key: x.saved.key, name: x.saved.name }] : []))}
          teams={season ? teams : []}
          teamCount={teamCount}
          sport={sport}
          withSchedule={season}
          status={status[d.uid] ?? { state: "idle" }}
          onChange={(b) => {
            setDrafts((l) => l.map((x) => (x.uid === b.uid ? b : x)));
            if (status[b.uid]?.state !== "idle") mark(b.uid, { state: "idle" });
          }}
          onSave={() => saveOne(d)}
          onDelete={() => remove(d)}
        />
      ))}
      {drafts.length === 0 && <p className="text-sm text-neutral-500">No brackets yet.</p>}
      <AddButton onClick={() => setDrafts((l) => [...l, blank(l.length + 1)])}>Add bracket</AddButton>
    </div>
  );
}
