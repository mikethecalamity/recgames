"use client";

import { useEffect, useRef, useState } from "react";
import { AddButton, afterPress, focusLeft, StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { Segmented } from "@/components/segmented";
import { Stepper } from "@/components/stepper";
import { Card, Field, Input, Select, Switch } from "@/components/ui";
import { FormatPicker } from "./settings/match-format";
import {
  combine,
  isCombined,
  parsePlayoffs,
  roundsOf,
  seedInTurn,
  separate,
  type PlayoffBracket,
  type PlayoffConfig,
  type SeedPick,
} from "@/lib/games/playoffs";
import { divisionSeed, seedOrder } from "@/lib/games/brackets";
import { ordinal } from "@/lib/ordinal";
import { clock } from "@/lib/games/dates";
import { beforeEnd, type RegularEnd } from "@/lib/games/season-playoffs";

type Result = { error?: string };
type Draft = PlayoffBracket & { uid: string; saved?: PlayoffBracket };
export interface EditorSport {
  scoring: "sets" | "score";
  /** "Set" or "Game" */
  set: string;
}

const link = "text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400";
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const encode = (p: SeedPick) =>
  p.kind === "seed"
    ? `s:${p.seed}${p.division === undefined ? "" : `:${p.division}`}`
    : p.kind === "team"
      ? `t:${p.team}`
      : `${p.kind === "championOf" ? "c" : "r"}:${p.bracket}`;
const decode = (v: string): SeedPick => {
  const [k, ...rest] = v.split(":");
  const x = rest.join(":");
  return k === "s"
    ? { kind: "seed", seed: Number(rest[0]), ...(rest[1] && { division: Number(rest[1]) }) }
    : k === "t"
      ? { kind: "team", team: x }
      : { kind: k === "c" ? "championOf" : "runnerUpOf", bracket: x };
};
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
/** `divisions`: how many a combined playoff takes seeds from; 0 for one overall list */
const seedAt = (n: number, divisions: number): SeedPick => (divisions ? seedInTurn(n, divisions) : { kind: "seed", seed: n });
const blank = (n: number, divisions: number): Draft => ({
  uid: uid(),
  key: "",
  name: `Bracket ${n}`,
  kind: "single",
  size: 4,
  thirdPlace: false,
  reset: false,
  seeds: [1, 2, 3, 4].map((seed) => seedAt(seed, divisions)),
  format: { all: { kind: "fixed", sets: 1 } },
  schedule: { dates: [], startTime: "18:00", minutesPerSet: 30 },
});

/** Seeds after a size change: keep the first picks, fill new rows with the lowest unused standings seed. */
function resize(seeds: SeedPick[], size: number, divisions: number): SeedPick[] {
  const out = seeds.slice(0, size);
  for (let n = 1; out.length < size; n++) {
    const next = seedAt(n, divisions);
    if (!out.some((s) => encode(s) === encode(next))) out.push(next);
  }
  return out;
}

/** First-round games between two seeds of one division, as "1st, North and 4th, North". */
function insideOne(seeds: SeedPick[], divisions: { name: string }[]): string[] {
  const order = seedOrder(2 ** Math.ceil(Math.log2(seeds.length)));
  return order.flatMap((s, i) => {
    const [a, b] = [seeds[s - 1], seeds[order[i + 1] - 1]];
    if (i % 2 || a?.kind !== "seed" || b?.kind !== "seed" || a.division === undefined || a.division !== b.division) return [];
    const name = divisions[a.division]?.name ?? "";
    return [`${divisionSeed(a.seed, name)} and ${divisionSeed(b.seed, name)}`];
  });
}

function BracketCard({
  d,
  others,
  teams,
  combined,
  teamCount,
  sport,
  withSchedule,
  status,
  onChange,
  onAdd,
  end,
  onBlurSave,
  onDelete,
}: {
  d: Draft;
  others: { key: string; name: string }[];
  teams: { id: string; name: string }[];
  /** The divisions a combined playoff takes its seeds from */
  combined: { name: string; teams: number }[] | null;
  teamCount: number | null;
  sport: EditorSport;
  withSchedule: boolean;
  status: RowStatus;
  /** `now`: a tap (pill, switch, chip) saves at once; typing waits until focus leaves the card */
  onChange: (b: Draft, now: boolean) => void;
  onAdd: () => void;
  /** When the season's regular games are over */
  end?: RegularEnd | null;
  onBlurSave: () => void;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  // The date being added, or changed (`was`)
  const [when, setWhen] = useState<{ was: string | null; date: string; time: string } | null>(null);
  const [whenError, setWhenError] = useState("");
  // Keep per-round formats to rounds that still exist after a change
  const patch = (p: Partial<Draft>, now = true) => {
    const next = { ...d, ...p };
    if ("byRound" in next.format) {
      const valid = new Set(roundsOf(next.kind, next.size, next.reset, next.thirdPlace).map((r) => r.key));
      next.format = { byRound: Object.fromEntries(Object.entries(next.format.byRound).filter(([k]) => valid.has(k))) };
    }
    onChange(next, now);
  };
  const rounds = roundsOf(d.kind, d.size, d.reset, d.thirdPlace);
  const byRound = "byRound" in d.format ? d.format.byRound : null;
  const allFormat = "all" in d.format ? d.format.all : (Object.values(d.format.byRound)[0] ?? { kind: "fixed" as const, sets: 1 });
  const seedCount = Math.max(teamCount ?? d.size, d.size);
  const inside = combined ? insideOne(d.seeds, combined) : [];
  const isNew = !d.saved;
  const nights = d.schedule.dates.map((date, i) => ({ date, time: d.schedule.startTimes?.[i] ?? d.schedule.startTime }));
  const setNights = (list: { date: string; time: string }[]) => {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    patch({ schedule: { ...d.schedule, dates: sorted.map((n) => n.date), startTimes: sorted.map((n) => n.time) } });
  };
  const openWhen = (w: typeof when) => {
    setWhen(w);
    setWhenError("");
  };
  /** Whether the date box is done with: false while it has something to fix */
  const keepWhen = () => {
    if (!when) return true;
    const rest = nights.filter((n) => n.date !== when.was);
    if (!when.date) setWhenError("Pick a date.");
    else if (!when.time) setWhenError("Pick a start time.");
    else if (rest.some((n) => n.date === when.date)) setWhenError("That date is already picked.");
    else if (beforeEnd(when.date, when.time, end)) setWhenError(end!.text);
    else {
      if (!nights.some((n) => n.date === when.date && n.time === when.time)) setNights([...rest, { date: when.date, time: when.time }]);
      openWhen(null);
      return true;
    }
    return false;
  };
  const keepLatest = useRef(keepWhen);
  useEffect(() => {
    keepLatest.current = keepWhen;
  });

  return (
    <Card>
      <div onBlur={(e) => focusLeft(e) && onBlurSave()} className="space-y-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Name">
              <Input value={d.name} maxLength={60} autoComplete="off" onChange={(e) => patch({ name: e.target.value }, false)} />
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
            chips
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
          <p className="text-sm font-medium">Teams in this bracket</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const size = Number(new FormData(e.currentTarget).get("size"));
              if (size >= 2 && size <= 32 && size !== d.size) patch({ size, seeds: resize(d.seeds, size, combined?.length ?? 0) });
            }}
            onBlur={(e) => e.currentTarget.requestSubmit()}
          >
            <Stepper name="size" label="teams" min={2} max={32} defaultValue={d.size} />
          </form>
        </div>

        {d.kind === "double" ? (
          <Switch
            label="Second final if needed"
            hint="If the team from the losers' side wins the final, both teams have one loss, so they play once more."
            checked={d.reset}
            onChange={(e) => patch({ reset: e.target.checked })}
          />
        ) : (
          <Switch label="Third-place game" checked={d.thirdPlace} onChange={(e) => patch({ thirdPlace: e.target.checked })} />
        )}

        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-sm font-medium">Seeds</legend>
          {teamCount === null && <p className="text-xs text-neutral-500">Set the number of teams in the league&apos;s settings.</p>}
          {d.seeds.map((s, i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="w-6 shrink-0 text-right text-sm tabular-nums text-neutral-500">{i + 1}</span>
              <Select
                aria-label={`Seed ${i + 1}`}
                value={encode(s)}
                onChange={(e) => patch({ seeds: d.seeds.map((x, n) => (n === i ? decode(e.target.value) : x)) })}
              >
                {combined && s.kind === "seed" && (s.division ?? 0) >= combined.length && (
                  <option value={encode(s)}>{ordinal(s.seed)}, a deleted division</option>
                )}
                {combined ? (
                  combined.map((v, k) => (
                    <optgroup key={k} label={v.name}>
                      {Array.from({ length: Math.max(v.teams, d.size, s.kind === "seed" ? s.seed : 0) }, (_, n) => (
                        <option key={n} value={encode({ kind: "seed", seed: n + 1, division: k })}>
                          {divisionSeed(n + 1, v.name)}
                        </option>
                      ))}
                    </optgroup>
                  ))
                ) : (
                  <optgroup label="Standings">
                    {Array.from({ length: seedCount }, (_, n) => (
                      <option key={n} value={`s:${n + 1}`}>
                        {ordinal(n + 1)} seed
                      </option>
                    ))}
                  </optgroup>
                )}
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
                {teams.length > 0 && (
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
          {inside.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Same division in the first round: {inside.join("; ")}. Change the seeds above to mix them.
            </p>
          )}
        </fieldset>

        {sport.scoring === "sets" && (
          <div className="space-y-3">
            <div
              onChange={(e) => {
                const v = (e.target as HTMLInputElement).value;
                if (v === "all" || v === "round")
                  patch({
                    format: v === "all" ? { all: allFormat } : { byRound: Object.fromEntries(rounds.map((r) => [r.key, allFormat])) },
                  });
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
                <div key={r.key} className="space-y-1.5">
                  <p className="text-sm font-medium">{r.name}</p>
                  <FormatPicker
                    id={`${d.uid}-${r.key}`}
                    set={sport.set}
                    value={byRound[r.key] ?? allFormat}
                    onChange={(f) => patch({ format: { byRound: { ...byRound, [r.key]: f } } })}
                  />
                </div>
              ))
            ) : (
              <FormatPicker id={`${d.uid}-all`} set={sport.set} value={allFormat} onChange={(f) => patch({ format: { all: f } })} />
            )}
          </div>
        )}

        {withSchedule && (
          <fieldset className="space-y-3">
            <legend className="mb-1.5 text-sm font-medium">When</legend>
            <div className="flex flex-wrap items-center gap-2">
              {nights.map((n) => (
                <span key={n.date} className="flex rounded-full bg-emerald-600 text-sm font-medium text-white">
                  <button
                    type="button"
                    title="Change"
                    onClick={() => openWhen({ was: n.date, ...n })}
                    className="rounded-l-full py-1.5 pl-3 pr-1 hover:bg-emerald-700"
                  >
                    {dayLabel(n.date)} · {clock(n.time)}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${dayLabel(n.date)}`}
                    onClick={() => {
                      openWhen(null);
                      setNights(nights.filter((x) => x.date !== n.date));
                    }}
                    className="rounded-r-full py-1.5 pl-1 pr-3 hover:bg-emerald-700"
                  >
                    ×
                  </button>
                </span>
              ))}
              {!when && (
                <AddButton onClick={() => openWhen({ was: null, date: "", time: nights.at(-1)?.time ?? d.schedule.startTime })}>
                  Add date
                </AddButton>
              )}
            </div>
            {when && (
              <div className="space-y-1.5" onBlur={(e) => focusLeft(e) && afterPress(() => keepLatest.current())}>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label="Date">
                    <Input
                      type="date"
                      autoFocus
                      value={when.date}
                      aria-invalid={!!whenError}
                      className={whenError ? "border-red-500! dark:border-red-500!" : ""}
                      onChange={(e) => openWhen({ ...when, date: e.target.value })}
                    />
                  </Field>
                  <Field label="Start time">
                    <Input type="time" value={when.time} onChange={(e) => openWhen({ ...when, time: e.target.value })} />
                  </Field>
                  <button
                    type="button"
                    // Safari doesn't focus a tapped button: without this, leaving the date would save it first
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => openWhen(null)}
                    className="rounded-lg px-2 py-2 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                  >
                    Cancel
                  </button>
                </div>
                {whenError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {whenError}
                  </p>
                )}
              </div>
            )}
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
          </fieldset>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
          <StatusText status={status} />
          {isNew && (
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onDelete}
                className="rounded-lg px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => keepWhen() && onAdd()}
                disabled={status.state === "saving"}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {status.state === "saving" ? "Saving…" : "Add bracket"}
              </button>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

/**
 * Brackets for a league (a template: no teams, no dates) or a season. Each bracket saves on its own (when focus leaves it, or at once on a tap): the whole saved
 * list is parsed and sent with that bracket changed. A new bracket is created by its Add bracket button. In a season, `leagueConfig` shows until the season changes it.
 */
export function PlayoffsEditor({
  initial,
  own: initialOwn = true,
  leagueConfig,
  template = false,
  teams = [],
  divisions = null,
  teamCount,
  sport,
  save,
  end,
}: {
  initial: PlayoffConfig;
  /** Season only: false = following the league */
  own?: boolean;
  leagueConfig?: PlayoffConfig;
  /** A season template: no dates to pick */
  template?: boolean;
  teams?: { id: string; name: string }[];
  /** Season only: its divisions, when they're on */
  divisions?: { name: string; teams: number }[] | null;
  teamCount: number | null;
  sport: EditorSport;
  save: (config: PlayoffConfig | null) => Promise<Result>;
  /** Season only: when its regular games are over; playoffs start after */
  end?: RegularEnd | null;
}) {
  const season = leagueConfig !== undefined;
  const [own, setOwn] = useState(initialOwn);
  // A season following the league still shows the league's brackets with their date pickers: a season needs its own
  // dates, so picking them (or any change) saves the season's own copy
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    (season && !initialOwn ? (leagueConfig ?? []) : initial).map((b) => ({ ...b, uid: uid(), saved: b })),
  );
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

  const latest = useRef(drafts);
  useEffect(() => {
    latest.current = drafts;
  });
  const busy = useRef(new Set<string>());
  const again = useRef(new Set<string>());

  /** Saves a bracket from the latest state: a saved one only if it changed; a new one only when `force`d (Add bracket). */
  async function run(id: string, force = false) {
    const d = latest.current.find((x) => x.uid === id);
    if (!d) return;
    const name = d.name.trim();
    const b0 = { ...strip(d), name };
    if (!force && (!d.saved || JSON.stringify(b0) === JSON.stringify(d.saved))) return;
    if (busy.current.has(id)) {
      again.current.add(id);
      return;
    }
    busy.current.add(id);
    mark(id, { state: "saving" });
    let key = d.saved?.key ?? d.key;
    if (!key) {
      const taken = new Set(latest.current.map((x) => x.saved?.key ?? x.key));
      const base = slug(name) || "bracket";
      key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
    }
    const b = { ...b0, key };
    const error = await send(latest.current.flatMap((x) => (x.uid === id ? [b] : x.saved ? [x.saved] : [])));
    busy.current.delete(id);
    if (error) mark(id, { state: "error", error });
    else {
      const done = (l: Draft[]) => l.map((x) => (x.uid === id ? { ...x, key, name: x.name === d.name ? name : x.name, saved: b } : x));
      latest.current = done(latest.current); // a save waiting for this one sees it at once
      setDrafts(done);
      mark(id, { state: "saved" });
      setOwn(true); // a season's first save makes the brackets its own
    }
    if (again.current.delete(id) && !error) setTimeout(() => void run(id), 0);
  }
  // Let this event's state update land first, then save from the latest state
  const soon = (id: string, force = false) => setTimeout(() => void run(id, force), 0);

  async function remove(d: Draft) {
    if (d.saved) {
      mark(d.uid, { state: "saving" });
      const error = await send(savedOf(drafts, d.uid));
      if (error) return mark(d.uid, { state: "error", error });
    }
    setDrafts((l) => l.filter((x) => x.uid !== d.uid));
  }

  const [shared, setShared] = useState(() => isCombined(season && !initialOwn ? (leagueConfig ?? []) : initial));
  const combined = divisions && shared ? divisions : null;
  /** Combined playoffs on or off: the same brackets, their seeds from the divisions in turn or from each one's own standings */
  async function share(on: boolean) {
    const turn = <T extends PlayoffBracket>(l: T[]) => (on ? combine(l, divisions!.length) : separate(l, divisions!.length));
    setTop({ state: "saving" }); // nothing below can be changed meanwhile
    // A bracket still saving would put its old seeds back
    while (busy.current.size) await new Promise((r) => setTimeout(r, 50));
    const config = turn(savedOf(latest.current));
    const error = config.length ? await send(config) : null;
    if (error) return setTop({ state: "error", error });
    setDrafts((l) => turn(l).map((d, i) => ({ ...d, saved: l[i].saved && turn([l[i].saved])[0] })));
    setShared(on);
    if (config.length) setOwn(true);
    setTop({ state: "saved" });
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
    setShared(isCombined(leagueConfig ?? []));
    setOwn(false);
    setTop({ state: "idle" });
  }

  if (season && !own && !drafts.length) {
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
            Change for this {template ? "template" : "season"}
          </button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {season ? (
        <div className="flex flex-wrap items-center gap-3">
          {own ? (
            <button type="button" className={link} onClick={backToLeague} disabled={top.state === "saving"}>
              Same as the league
            </button>
          ) : (
            <p className="text-sm text-neutral-500">
              These are the league&apos;s brackets.{" "}
              {template
                ? "Any change makes them this template's own."
                : "Pick each one's dates below; any change makes them this season's own."}
            </p>
          )}
          <StatusText status={top} />
        </div>
      ) : (
        <p className="text-sm text-neutral-500">Dates are picked per season. Each season starts with these brackets.</p>
      )}
      {divisions && (
        <Card>
          <Switch
            label="Combined playoffs"
            hint={
              shared
                ? "One set of brackets for every division. Seeds are places in a division."
                : "Off, each division plays the brackets below on its own."
            }
            checked={shared}
            disabled={top.state === "saving"}
            onChange={(e) => void share(e.target.checked)}
          />
        </Card>
      )}
      <div inert={top.state === "saving"} className="space-y-6">
        {drafts.map((d) => (
          <BracketCard
            key={d.uid}
            d={d}
            others={drafts.flatMap((x) => (x.uid !== d.uid && x.saved ? [{ key: x.saved.key, name: x.saved.name }] : []))}
            // Each division plays the brackets, so a team by name would be in all of them
            teams={
              !season ? [] : !divisions || combined ? teams : teams.filter((t) => d.seeds.some((s) => s.kind === "team" && s.team === t.id))
            }
            combined={combined}
            teamCount={teamCount}
            sport={sport}
            withSchedule={season && !template}
            status={status[d.uid] ?? { state: "idle" }}
            onChange={(b, now) => {
              setDrafts((l) => l.map((x) => (x.uid === b.uid ? b : x)));
              if (status[b.uid]?.state !== "idle") mark(b.uid, { state: "idle" });
              if (now) soon(b.uid);
            }}
            end={end}
            onAdd={() => soon(d.uid, true)}
            onBlurSave={() => soon(d.uid)}
            onDelete={() => remove(d)}
          />
        ))}
      </div>
      {drafts.length === 0 && <p className="text-sm text-neutral-500">No brackets yet.</p>}
      <AddButton onClick={() => setDrafts((l) => [...l, blank(l.length + 1, combined?.length ?? 0)])}>Add bracket</AddButton>
    </div>
  );
}
