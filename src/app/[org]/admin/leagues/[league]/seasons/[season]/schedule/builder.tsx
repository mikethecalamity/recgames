"use client";

import { Icon } from "@/components/icon";
import { arrayMove } from "@dnd-kit/sortable";
import { SortableItem, SortableList } from "@/components/sortable";
import { useEffect, useRef, useState } from "react";
import { StatusText, TrashButton, type RowStatus } from "@/components/autosave";
import { Card, Checkbox, Field, Select } from "@/components/ui";
import {
  DEFAULT_SETTINGS,
  divisionNotes,
  freeFirst,
  issuesOf,
  keepIds,
  meetingsLine,
  multiDay,
  rulesInUse,
  nextGame,
  nightGone,
  nightOver,
  PER_WEEK,
  planSeason,
  sortGames,
  unevenLine,
  runSeconds,
  type Ended,
  type Game,
  type Night,
  type Settings,
  type Setup,
} from "@/lib/games/season-build";
import { RULE_LABELS } from "@/lib/games/season-solver";
import type { Sport } from "@/lib/games/sports";
import { TeamConflicts } from "./conflicts";
import { ImportCard } from "./import-card";
import { ScheduleChecker } from "./schedule-checker";
import type { Job, Reply } from "./solve.worker";
import { clock } from "@/lib/games/dates";
import { crossDivision } from "@/lib/games/divisions";

/** Why a run ended */
const ENDED: Record<Ended, string> = {
  best: "Done. No schedule can score better on your rules with these teams and locked games, so more time wouldn't help.",
  quiet: "Done early: nothing better had turned up for a while.",
  time: "Done.",
  timesOnly: "Done. Only times and venues were moved.",
};
const elapsed = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const btn = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";
const primary = `${btn} bg-emerald-600 text-white hover:bg-emerald-700`;
const secondary = `${btn} border border-neutral-300 hover:border-emerald-500 dark:border-neutral-700`;
const chip = "rounded-full border px-3 py-1 text-xs font-medium transition disabled:opacity-50";
const chipOff = `${chip} border-neutral-300 hover:border-emerald-500 dark:border-neutral-700`;
const chipOn = `${chip} border-emerald-600 bg-emerald-600 text-white`;
const amber = "text-amber-700 dark:text-amber-400";
const red = "text-red-600 dark:text-red-400";

const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const pack = (games: Game[]) =>
  JSON.stringify(games.map((g) => [g.night, g.slot, g.place, g.home, g.away, !!g.locked, !!g.exhibition]).sort());

export function ScheduleBuilder({
  setup: loaded,
  conflicts,
  fromPlayers,
  saveConflict,
  sport,
  savedSettings,
  savedGames,
  loadedVersion,
  links,
  save,
  saveSettings,
}: {
  setup: Setup;
  /** Team pairs never at the same time: added on this page, and worked out from player rules */
  conflicts: [string, string][];
  fromPlayers: [string, string][];
  /** Undefined when the season can't be changed */
  saveConflict?: (a: string, b: string, on: boolean) => Promise<{ error?: string }>;
  sport: Sport;
  savedSettings: Settings;
  savedGames: Game[];
  /** The schedule's version as loaded, so a save can't overwrite someone else's */
  loadedVersion: number | null;
  links: Record<"teams" | "venues" | "settings", string>;
  save: (input: {
    games: Game[];
    version: number | null;
    played: string[];
  }) => Promise<{ error?: string; version?: number | null; games?: Game[] }>;
  /** Saves the settings alone, leaving the saved games as they are */
  saveSettings: (settings: Settings) => Promise<{ error?: string }>;
}) {
  const [pairs, setPairs] = useState(conflicts);
  const setup = { ...loaded, apart: [...pairs, ...fromPlayers] };
  const [games, setGames] = useState(savedGames);
  const [settings, setSettings] = useState(savedSettings);
  const [saved, setSaved] = useState(savedGames);
  const [settingsStatus, setSettingsStatus] = useState<RowStatus>({ state: "idle" });
  const settingsSave = useRef(0);
  const [run, setRun] = useState<{ ms: number; seconds: number; got: boolean; found: number } | null>(null);
  /** The newest schedule of the run, not yet on the page (it changes at most once a second) */
  const pending = useRef<Game[] | null>(null);
  const [ask, setAsk] = useState<Job["kind"] | null>(null);
  const [note, setNote] = useState<{ error?: boolean; text: string } | null>(null);
  const [status, setStatus] = useState<RowStatus>({ state: "idle" });
  const [open, setOpen] = useState<number | null>(null);
  const [swap, setSwap] = useState<number | null>(null);
  const worker = useRef<Worker | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ticker = useRef<ReturnType<typeof setInterval>>(undefined);
  const seed = useRef(1);
  const version = useRef(loadedVersion);
  /** On a phone the games and the checker are tabs; on desktop they're side by side */
  const [tab, setTab] = useState<"games" | "checker">("games");
  const panes = useRef<HTMLDivElement>(null);
  // The first schedule of a run is on the page: bring it into view, so it can be watched
  const got = !!run?.got;
  useEffect(() => {
    if (got) panes.current?.scrollIntoView({ block: "start" });
  }, [got]);
  /** Where the last game added by hand went, so the next one starts there */
  const [lastNight, setLastNight] = useState<string>();
  const added = useRef<number | null>(null);
  const [importing, setImporting] = useState(false);
  /** Folded away while a schedule is being made, so the games are what's on the screen */
  const [settingsOpen, setSettingsOpen] = useState(true);
  const underway = !!loaded.underway;

  const dirty = pack(games) !== pack(saved);
  const settingsUnsaved = settingsStatus.state === "saving" || settingsStatus.state === "error";
  const busy = !!run || status.state === "saving";
  const plan = planSeason(setup, settings);
  const issues = issuesOf(setup, games);
  const flagged = new Set(issues.flatMap((i) => i.matchIds.map(Number)));
  // The save refuses these (checkGames)
  const errors = issues.filter((i) => i.level === "error");
  const errorsOf = (i: number) => [...new Set(errors.filter((e) => e.matchIds.includes(String(i))).map((e) => e.text))];
  const names = new Map(setup.teams.map((t) => [t.id, t.name]));
  const name = (id: string) => names.get(id) ?? "To be set";
  const night = new Map(setup.nights.map((n) => [n.dayId, n]));

  const show = () => {
    const next = pending.current;
    pending.current = null;
    if (next) setGames(next);
  };
  const stop = () => {
    show();
    worker.current?.terminate();
    worker.current = null;
    clearTimeout(timer.current);
    clearInterval(ticker.current);
    setRun(null);
  };
  useEffect(
    () => () => {
      worker.current?.terminate();
      clearTimeout(timer.current);
      clearInterval(ticker.current);
    },
    [],
  );
  useEffect(() => {
    if (added.current === null) return;
    document.getElementById(`game-${added.current}`)?.scrollIntoView({ block: "center" });
    added.current = null;
  }, [games]);
  useEffect(() => {
    if (!dirty && !settingsUnsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, settingsUnsaved]);

  function start(kind: Job["kind"]) {
    stop();
    setAsk(null);
    setOpen(null);
    setSwap(null);
    setNote(null);
    setStatus({ state: "idle" });
    setSettingsOpen(false);
    let w: Worker;
    try {
      w = new Worker(new URL("./solve.worker.ts", import.meta.url));
    } catch {
      setNote({ error: true, text: "This browser couldn't start the generator. Try an up-to-date browser." });
      return;
    }
    worker.current = w;
    let heard = false;
    let latest = games;
    let got = false;
    const seconds = runSeconds(plan, games.filter((g) => g.locked).length);
    setRun({ ms: 0, seconds, got, found: 0 });
    ticker.current = setInterval(() => {
      show();
      setRun((r) => r && { ...r, ms: r.ms + 1000 });
    }, 1000);
    w.onmessage = ({ data }: MessageEvent<Reply>) => {
      heard = true;
      if ("error" in data) {
        setNote({ error: true, text: data.error });
        stop();
      } else if ("done" in data) {
        if (issuesOf(setup, latest).some((i) => i.level === "error")) {
          setNote({ error: true, text: "It still has clashes that need fixing: see the list below." });
        } else {
          const spots = (list: Game[]) =>
            list
              .map((g) => [g.night, g.slot, g.place, g.home, g.away].join())
              .sort()
              .join("|");
          const same = kind === "improve" && spots(latest) === spots(games);
          setNote({ text: `${ENDED[data.done]} ${same ? "Nothing was changed." : "Check it over, then save."}` });
        }
        stop();
      } else {
        if (!data.games) return;
        pending.current = latest = data.games;
        // The first shows at once; better ones on the next tick
        if (!got) show();
        got = true;
        setRun((r) => r && { ...r, got, found: r.ms });
      }
    };
    w.onerror = () => {
      setNote({
        error: true,
        text: heard
          ? "The generator stopped unexpectedly. Try again; if it keeps happening, close other tabs first."
          : "The generator didn't load. Check your connection, reload the page and try again.",
      });
      stop();
    };
    // A safety net well past the run's own time, for seasons too big to finish a run in it
    const cap = Math.max(300, seconds * 1.5) * 1000;
    timer.current = setTimeout(() => {
      setNote({ text: "Stopped at the time limit. Any schedule shown is the best found by then; Improve can carry on." });
      stop();
    }, cap);
    const job: Job = {
      kind,
      setup,
      settings,
      games: kind === "generate" ? games.filter((g) => g.locked) : games,
      seconds,
      seed: seed.current++,
    };
    w.postMessage(job);
  }

  function request(kind: Job["kind"]) {
    if (kind === "generate" && games.length) setAsk(kind);
    else start(kind);
  }

  async function onSave() {
    setStatus({ state: "saving" });
    try {
      const r = await save({ games, version: version.current, played: games.flatMap((g) => (g.played && g.id ? [g.id] : [])) });
      if (r.version !== undefined) version.current = r.version;
      // Editing is off while saving, so the saved games (now with ids) can replace what's shown
      if (r.games) setGames(r.games);
      if (r.error) return setStatus({ state: "error", error: r.error });
      setSaved(r.games ?? games);
      setNote(null);
      setStatus({ state: "saved" });
    } catch {
      setStatus({ state: "error", error: "Couldn't reach the server. Check your connection and try again." });
    }
  }

  /** Settings save on their own as they change, whatever the games are doing */
  async function changeSettings(next: Settings) {
    setSettings(next);
    const mine = ++settingsSave.current;
    setSettingsStatus({ state: "saving" });
    const error = await saveSettings(next).then(
      (r) => r.error,
      () => "Couldn't reach the server, so this isn't saved. Check your connection.",
    );
    // A later change has its own save
    if (mine === settingsSave.current) setSettingsStatus(error ? { state: "error", error } : { state: "saved" });
  }

  const change = (i: number, patch: Partial<Game>) => {
    setGames((list) => list.map((g, j) => (j === i ? { ...g, ...patch } : g)));
    setStatus({ state: "idle" });
  };
  const swapWith = (i: number) => {
    const a = games[swap!];
    const b = games[i];
    setGames((list) =>
      list.map((g, j) =>
        j === swap
          ? { ...g, night: b.night, slot: b.slot, place: b.place }
          : j === i
            ? { ...g, night: a.night, slot: a.slot, place: a.place }
            : g,
      ),
    );
    setSwap(null);
    setStatus({ state: "idle" });
  };
  // Games per week only means something with several game nights a week
  const severalDays = multiDay(setup.nights);
  const ranked = rulesInUse(setup, settings, plan);
  const repeats = (["time", "court", "day"] as const)
    .filter((k) => ranked.includes(`${k}_split`))
    .map((k) => (k === "court" ? "venue" : k));
  /** The rules shown here in a new order; one that isn't keeps its place. */
  const rank = (order: typeof ranked) => {
    const next = [...order];
    changeSettings({ ...settings, rules: settings.rules.map((r) => (ranked.includes(r) ? next.shift()! : r)) });
  };

  const next = nextGame(setup, games, lastNight);
  const ahead = setup.nights.filter((n) => !nightGone(setup, n));
  const noAdd =
    // With no nights, times, venues or teams yet, the list of problems says what to do
    next || !setup.nights.length || setup.teams.length < 2
      ? null
      : !ahead.length
        ? "No games can be added: every game night is over. Add dates in the season's settings."
        : ahead.some((n) => n.slots.length && n.places.length)
          ? `No games can be added: every time and venue${underway ? " from today on" : ""} is taken.`
          : null;
  const add = () => {
    if (!next) return;
    setLastNight(next.night);
    added.current = games.length;
    setTab("games");
    setGames([...games, next]);
    setOpen(games.length);
    setSwap(null);
    setAsk(null);
    setStatus({ state: "idle" });
  };
  /** Off the page's schedule; saved with the rest, and Discard brings them back */
  const remove = (which: number[], ask: string) => {
    if (!confirm(`${ask} Nothing changes for anyone else until you save.`)) return;
    setGames((list) => list.filter((_, j) => !which.includes(j)));
    setOpen(null);
    setSwap(null);
    setStatus({ state: "idle" });
  };
  const load = (list: Game[]) => {
    setGames(sortGames(setup, keepIds(setup, saved, list)));
    setImporting(false);
    setOpen(null);
    setSwap(null);
    setStatus({ state: "idle" });
    setNote({ text: `${plural(list.length, "game")} loaded. Look them over, then Save schedule.` });
  };
  const locked = games.filter((g) => g.locked).length;
  const unlocked = games.flatMap((g, i) => (g.locked ? [] : [i]));
  const unplayed = games.flatMap((g, i) => (g.played ? [] : [i]));
  const lockedText = `${locked} ${underway ? "played or " : ""}locked game${locked === 1 ? "" : "s"}`;
  const nightsLeft = setup.nights.filter((n) => !nightOver(setup, n)).length;
  const swiss = underway && settings.swiss !== null;
  const fact = meetingsLine(plan);
  const notes = divisionNotes(setup, plan);
  const divided = !!setup.divisions;

  const order = (n: Night | undefined, g: Game) =>
    (n?.slots.findIndex((s) => s.id === g.slot) ?? -1) * 1000 + (n?.places.findIndex((p) => p.key === g.place) ?? -1);
  const nightsShown = [...setup.nights.map((n) => n.dayId), ""].flatMap((id) => {
    const n = night.get(id);
    const list = games
      .map((g, i) => ({ g, i }))
      .filter(({ g }) => (night.has(g.night) ? g.night : "") === id)
      .sort((a, b) => order(n, a.g) - order(n, b.g));
    return list.length ? [{ id, night: n, list }] : [];
  });

  const editor = (g: Game, i: number) => {
    const n = night.get(g.night);
    const offered = freeFirst(
      setup,
      games.filter((_, j) => j !== i),
      g.night,
    );
    const pick = (label: string, value: string, options: [string, string][], set: (v: string) => void) => (
      <Field label={label}>
        <Select value={value} disabled={busy} onChange={(e) => set(e.target.value)}>
          {!options.some(([v]) => v === value) && <option value={value}>Pick one</option>}
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </Select>
      </Field>
    );
    return (
      <div className="grid gap-3 pt-2 sm:grid-cols-3">
        {pick(
          "Night",
          g.night,
          setup.nights.map((x) => [x.dayId, day(x.date)]),
          (v) => {
            // Keep the same time and court on the new night where it has them
            const to = night.get(v)!;
            setLastNight(v);
            const at = n?.slots.findIndex((s) => s.id === g.slot) ?? -1;
            const on = n?.places.findIndex((p) => p.key === g.place) ?? -1;
            change(i, { night: v, slot: to.slots[at]?.id ?? "", place: to.places[on]?.key ?? "" });
          },
        )}
        {pick(
          "Time",
          g.slot,
          (n?.slots ?? []).map((s) => [s.id, clock(s.time)]),
          (v) => change(i, { slot: v }),
        )}
        {pick(
          "Venue",
          g.place,
          (n?.places ?? []).map((p) => [p.key, p.label]),
          (v) => change(i, { place: v }),
        )}
        {pick(
          "Home",
          g.home,
          offered.map((t) => [t.id, t.name]),
          (v) => change(i, { home: v }),
        )}
        {pick(
          "Away",
          g.away,
          offered.map((t) => [t.id, t.name]),
          (v) => change(i, { away: v }),
        )}
        <label className="flex items-center gap-2 text-sm sm:self-end sm:py-2">
          <input
            type="checkbox"
            checked={!!g.exhibition}
            disabled={busy}
            onChange={(e) => change(i, e.target.checked ? { exhibition: true, locked: true } : { exhibition: undefined })}
            className="h-4 w-4 accent-emerald-600"
          />
          <span>
            Exhibition <span className="text-neutral-500">(doesn&apos;t count in the standings)</span>
          </span>
        </label>
      </div>
    );
  };

  /** A day's lock (just another way to press each game's: on while all of them are) and its trash can */
  const dayButtons = (n: Night | undefined, list: { g: Game; i: number }[]) => {
    const open = list.filter(({ g }) => !g.played);
    if (!open.length) return null;
    const can = nightOver(setup, n) ? [] : open.filter(({ g }) => !g.exhibition).map(({ i }) => i);
    const all = open.every(({ g }) => g.locked);
    const when = n ? `on ${day(n.date)}` : "with no night";
    const kept = list.length - open.length;
    return (
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          className={all ? chipOn : chipOff}
          disabled={busy || !can.length}
          aria-pressed={all}
          aria-label={`Lock every game ${when}`}
          title={all ? "Unlock the whole day" : "Lock the whole day"}
          onClick={() => {
            setGames((list) => list.map((g, j) => (can.includes(j) ? { ...g, locked: !all } : g)));
            setStatus({ state: "idle" });
          }}
        >
          {all ? <Icon name="lock" /> : <Icon name="unlock" />}
        </button>
        <TrashButton
          label={`Remove every game ${when}`}
          disabled={busy}
          onClick={() =>
            remove(
              open.map(({ i }) => i),
              `Remove ${plural(open.length, "game")} ${when}?${kept ? ` ${plural(kept, "game")} with a result will stay.` : ""}`,
            )
          }
        />
      </div>
    );
  };

  // Not while games are only being entered by hand
  const uneven = games.some((g) => !g.locked) ? unevenLine(setup, games) : null;

  return (
    <>
      <div className="max-w-2xl space-y-6">
        <Card title={underway ? "The rest of the season" : games.length ? "Make it again" : "Make the schedule"}>
          {underway && (
            <p className="text-sm text-neutral-500">
              Played games and nights that are over stay as they are.{" "}
              {nightsLeft
                ? `Generate fills the ${plural(nightsLeft, "night")} left after today and counts what was already played.`
                : "No nights are left after today for Generate to fill."}
            </p>
          )}
          {plan.problems.length > 0 && (
            <ul className={`space-y-1 text-sm ${amber}`}>
              {plan.problems.map((p) => (
                <li key={p.text}>
                  <Icon name="warning" label="Warning" /> {p.text}{" "}
                  {p.page && (
                    <a href={links[p.page]} className="font-medium underline">
                      {p.page === "teams" ? "Teams" : p.page === "venues" ? "Venues" : "Season settings"}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!swiss && plan.room > 0 && (
            <p className="text-sm text-neutral-500">
              {plural(plan.needed, "game")} needed · room for {plan.room} on {plural(setup.nights.length, "night")}
            </p>
          )}
          {!swiss && fact && <p className="text-sm text-neutral-500">{fact}</p>}
          {!swiss &&
            notes.map((text) => (
              <p key={text} className={`text-sm ${amber}`}>
                {text}
              </p>
            ))}
          <button
            type="button"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen(!settingsOpen)}
            className="flex w-full items-center justify-between rounded-lg border border-neutral-200 px-3 py-2 text-sm font-medium dark:border-neutral-800"
          >
            Settings <span aria-hidden>{settingsOpen ? "▴" : "▾"}</span>
          </button>
          {settingsOpen && (
            <div className="space-y-4">
              {underway && (
                <Field
                  label="Who plays whom"
                  hint={
                    swiss
                      ? `Teams meet others near them in the standings, and nobody twice until they have to.${settings.swiss ? " Later nights stay empty, so you can generate them once new scores are in." : ""}`
                      : undefined
                  }
                >
                  <Select
                    value={settings.swiss ?? ""}
                    disabled={busy}
                    onChange={(e) => changeSettings({ ...settings, swiss: e.target.value === "" ? null : Number(e.target.value) })}
                  >
                    <option value="">{divided && settings.cross !== "mixed" ? "By division" : "Everyone plays everyone"}</option>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        By the standings (Swiss) · next {n === 1 ? "night" : `${n} nights`}
                      </option>
                    ))}
                    <option value={0}>By the standings (Swiss) · every night left</option>
                  </Select>
                </Field>
              )}
              {divided && swiss && (
                <Field
                  label="Opponents"
                  hint={settings.swissVs === "other" ? "Matched by place in the division: 1st plays near 1st." : undefined}
                >
                  <Select
                    value={settings.swissVs ?? ""}
                    disabled={busy}
                    onChange={(e) => changeSettings({ ...settings, swissVs: (e.target.value || undefined) as Settings["swissVs"] })}
                  >
                    <option value="">Own division</option>
                    <option value="other">Other division</option>
                    <option value="anyone">Anyone</option>
                  </Select>
                </Field>
              )}
              {divided && !swiss && (
                <div className="space-y-2">
                  <Checkbox
                    label="Cross-division games"
                    hint="Off, teams play only their own division."
                    checked={!!settings.cross}
                    disabled={busy}
                    onChange={(e) => changeSettings({ ...settings, cross: e.target.checked ? "first" : undefined })}
                  />
                  {settings.cross && (
                    <Checkbox
                      label="Finish own division first"
                      hint="Everyone plays each team in their division once, then cross-division games fill the rest. Off, they're mixed in."
                      checked={settings.cross === "first"}
                      disabled={busy}
                      onChange={(e) => changeSettings({ ...settings, cross: e.target.checked ? "first" : "mixed" })}
                    />
                  )}
                </div>
              )}
              <Field label="How many games">
                <Select
                  value={settings.meetings ?? ""}
                  disabled={busy}
                  onChange={(e) => changeSettings({ ...settings, meetings: e.target.value ? Number(e.target.value) : null })}
                >
                  <option value="">Fill every night</option>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      Each pair plays {n === 1 ? "once" : n === 2 ? "twice" : `${n} times`}
                    </option>
                  ))}
                </Select>
              </Field>
              {severalDays && (
                <div className="space-y-1">
                  <p className="text-sm font-medium">Games per week for each team</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Games per week for each team">
                    {[null, ...PER_WEEK].map((k) => (
                      <button
                        key={k ?? "auto"}
                        type="button"
                        disabled={busy}
                        aria-pressed={settings.perWeek === k}
                        className={settings.perWeek === k ? chipOn : chipOff}
                        onClick={() => changeSettings({ ...settings, perWeek: k })}
                      >
                        {k ?? "Automatic"}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {ranked.length > 1 && (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">Rule order</summary>
                  <p className="mt-2 text-xs text-neutral-500">
                    A rule never gives way to one below it. Rules that can&apos;t matter in this season aren&apos;t listed.
                    {repeats.length > 0 &&
                      ` After all of these, teams get as few repeats of the same ${new Intl.ListFormat("en", { type: "disjunction" }).format(repeats).replace(", or", " or")} in a row as possible.`}
                  </p>
                  <SortableList ids={ranked} onReorder={rank}>
                    <ol className="mt-2 space-y-1">
                      {ranked.map((r, i) => (
                        <SortableItem
                          key={r}
                          id={r}
                          label={RULE_LABELS[r]}
                          disabled={busy}
                          className="flex items-center justify-between gap-2 text-sm"
                        >
                          {(grip) => (
                            <>
                              <span>
                                {grip} {i + 1}. {RULE_LABELS[r]}
                              </span>
                              <span className="flex shrink-0 gap-1">
                                <button
                                  type="button"
                                  className={chipOff}
                                  disabled={busy || i === 0}
                                  onClick={() => rank(arrayMove(ranked, i, i - 1))}
                                  aria-label={`Move up: ${RULE_LABELS[r]}`}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className={chipOff}
                                  disabled={busy || i === ranked.length - 1}
                                  onClick={() => rank(arrayMove(ranked, i, i + 1))}
                                  aria-label={`Move down: ${RULE_LABELS[r]}`}
                                >
                                  ↓
                                </button>
                              </span>
                            </>
                          )}
                        </SortableItem>
                      ))}
                    </ol>
                  </SortableList>
                  <button
                    type="button"
                    className={`${chipOff} mt-2`}
                    disabled={busy}
                    onClick={() => changeSettings({ ...settings, rules: DEFAULT_SETTINGS.rules })}
                  >
                    Default order
                  </button>
                </details>
              )}
              {saveConflict && (
                <TeamConflicts
                  teams={setup.teams}
                  pairs={pairs}
                  fromPlayers={fromPlayers}
                  disabled={busy}
                  save={saveConflict}
                  onChange={setPairs}
                />
              )}
            </div>
          )}
          <div role="status">
            <StatusText status={settingsStatus} />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {run ? (
              <span className="text-sm text-neutral-500">Working…</span>
            ) : ask ? (
              <>
                <span className="text-sm">
                  {ask === "generate" &&
                    games.length > 0 &&
                    (locked ? `Your ${lockedText} will stay. ` : "No games are locked. ") +
                      (games.length > locked ? "The others are replaced; nothing is saved until you save." : "The rest is filled in.")}
                </span>
                <button type="button" onClick={() => start(ask)} className={primary}>
                  Start
                </button>
                <button type="button" onClick={() => setAsk(null)} className={secondary}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy || plan.problems.length > 0}
                  onClick={() => request("generate")}
                  className={games.length ? secondary : primary}
                >
                  Generate
                </button>
                {games.length > 0 && (
                  <button
                    type="button"
                    disabled={busy || plan.problems.length > 0}
                    onClick={() => request("improve")}
                    className={secondary}
                  >
                    Improve
                  </button>
                )}
                <button type="button" disabled={busy || !next} onClick={add} className={secondary}>
                  Add game
                </button>
                {!underway && (
                  <button type="button" disabled={busy} onClick={() => setImporting(true)} className={secondary}>
                    Import schedule
                  </button>
                )}
                {unlocked.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      remove(
                        unlocked,
                        `Remove ${unlocked.length === 1 ? "the 1 unlocked game" : `all ${unlocked.length} unlocked games`}?${locked ? ` Your ${lockedText} will stay.` : ""}`,
                      )
                    }
                    className={secondary}
                  >
                    Clear unlocked
                  </button>
                )}
                {unplayed.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const results = games.length - unplayed.length;
                      remove(
                        unplayed,
                        `Remove ${unplayed.length === 1 ? "the 1 game" : `all ${unplayed.length} games`}, locked ones too?${results ? ` ${plural(results, "game")} with a result will stay.` : ""}`,
                      );
                    }}
                    className={secondary}
                  >
                    Clear all
                  </button>
                )}
              </>
            )}
          </div>
          {noAdd && !busy && <p className={`text-sm ${amber}`}>{noAdd}</p>}
          <p className="text-xs text-neutral-500">
            {locked
              ? `Generate and Improve keep your ${lockedText} where ${locked === 1 ? "it is" : "they are"}.`
              : "Games you add by hand are locked: Generate fills in around them."}
          </p>
          {note && <p className={`text-sm ${note.error ? red : "text-neutral-500"}`}>{note.text}</p>}
        </Card>

        {importing && !busy && (
          <ImportCard setup={setup} sport={sport} replaces={games.length} links={links} onLoad={load} onClose={() => setImporting(false)} />
        )}

        {issues.length > 0 && (
          <Card title="Clashes">
            <ul className="space-y-1 text-sm">
              {issues.slice(0, 30).map((i, k) => (
                <li key={k} className={i.level === "error" ? red : amber}>
                  {night.has(games[Number(i.matchIds[0])].night) && `${day(night.get(games[Number(i.matchIds[0])].night)!.date)}: `}
                  {i.text}
                  {i.stuck && i.level === "warning" && (
                    <span className="block text-xs">
                      <Icon name="lock" /> These games are locked, so Improve can’t fix it. Unlock one, then press Improve.
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {issues.length > 30 && <p className="text-xs text-neutral-500">And {issues.length - 30} more.</p>}
          </Card>
        )}

        {uneven && <p className={`text-sm ${amber}`}>{uneven}</p>}
      </div>

      <div ref={panes} className="scroll-mt-4 space-y-4">
        {games.length > 0 && (
          <div className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm font-medium dark:bg-neutral-900 lg:hidden" role="tablist">
            {(["games", "checker"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`flex-1 rounded-md px-3 py-1.5 transition ${
                  tab === t
                    ? "bg-white shadow-sm dark:bg-neutral-800"
                    : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                }`}
              >
                {t === "games" ? "Schedule" : "Schedule checker"}
              </button>
            ))}
          </div>
        )}
        <div className="items-start gap-6 lg:grid lg:grid-cols-2">
          <div className={`min-w-0 space-y-6 ${tab === "games" ? "" : "hidden lg:block"}`}>
            {nightsShown.map(({ id, night: n, list }) => (
              <Card key={id} title={n ? day(n.date) : "No night"} action={dayButtons(n, list)}>
                <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {list.map(({ g, i }) => (
                    <li
                      key={i}
                      id={`game-${i}`}
                      className={`py-2 ${flagged.has(i) ? `border-l-4 pl-2 ${errorsOf(i).length ? "border-l-red-500" : "border-l-amber-500"}` : ""}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-neutral-500">
                            {n?.slots.some((s) => s.id === g.slot) ? clock(n.slots.find((s) => s.id === g.slot)!.time) : "No time"} ·{" "}
                            {n?.places.find((p) => p.key === g.place)?.label ?? "No venue"}
                            {g.exhibition && " · Exhibition"}
                            {crossDivision(setup.divisions ?? null, g.home, g.away) && " · Cross-division"}
                          </p>
                          <p className="text-sm">
                            {name(g.home)} <span className="text-neutral-500">vs</span> {name(g.away)}
                          </p>
                        </div>
                        {g.played ? (
                          <span className="shrink-0 text-xs text-neutral-500">
                            <Icon name="lock" label="Locked" /> {g.played}
                          </span>
                        ) : (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              className={g.locked ? chipOn : chipOff}
                              disabled={busy || !!g.exhibition || nightOver(setup, n)}
                              aria-pressed={!!g.locked}
                              aria-label="Lock this game"
                              title={
                                g.exhibition
                                  ? "An exhibition is always locked"
                                  : nightOver(setup, n)
                                    ? "This night is over, so Generate won't move it"
                                    : g.locked
                                      ? "Locked: Generate won't move it"
                                      : "Lock"
                              }
                              onClick={() => change(i, { locked: !g.locked })}
                            >
                              {g.locked ? <Icon name="lock" /> : <Icon name="unlock" />}
                            </button>
                            <button
                              type="button"
                              className={swap === i ? chipOn : chipOff}
                              disabled={busy}
                              onClick={() => (swap === null ? setSwap(i) : swap === i ? setSwap(null) : swapWith(i))}
                            >
                              {swap === null ? "Swap" : swap === i ? "Cancel" : "Swap here"}
                            </button>
                            <button
                              type="button"
                              className={open === i ? chipOn : chipOff}
                              disabled={busy}
                              aria-expanded={open === i}
                              onClick={() => setOpen(open === i ? null : i)}
                            >
                              {open === i ? "Done" : "Edit"}
                            </button>
                            <TrashButton
                              label={`Remove ${name(g.home)} vs ${name(g.away)}`}
                              disabled={busy}
                              onClick={() => remove([i], `Remove ${name(g.home)} vs ${name(g.away)}?`)}
                            />
                          </div>
                        )}
                      </div>
                      {open === i && !g.played && editor(g, i)}
                      {errorsOf(i).map((text) => (
                        <p key={text} className={`pt-1 text-xs ${red}`}>
                          {text}
                        </p>
                      ))}
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          <div
            className={`min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto ${tab === "checker" ? "" : "hidden lg:block"}`}
          >
            <ScheduleChecker setup={setup} games={games} />
          </div>
        </div>
      </div>

      {run && (
        <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-3 border-t border-neutral-200 bg-white py-3 dark:border-neutral-800 dark:bg-neutral-950">
          <span className="text-sm" role="status">
            {run.ms < run.seconds * 1000 ? `${elapsed(run.seconds * 1000 - run.ms)} left` : "Finishing up"}
            {run.got && ` · Better schedule found ${Math.round((run.ms - run.found) / 1000)} s ago`}
          </span>
          <progress className="h-2 w-32 accent-emerald-600" value={Math.min(run.ms / 1000, run.seconds)} max={run.seconds} />
          <button type="button" onClick={stop} className={run.got ? primary : secondary}>
            {run.got ? "This is good" : "Cancel"}
          </button>
        </div>
      )}

      {!run && (dirty || status.state !== "idle") && (
        <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 bg-white py-3 dark:border-neutral-800 dark:bg-neutral-950">
          <span className={`text-sm font-medium ${dirty ? amber : ""}`}>
            {dirty ? "Unsaved changes" : ""}
            {dirty && errors.length > 0 && <span className={`block ${red}`}>Fix the games marked in red to save.</span>}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <StatusText status={dirty && status.state === "saved" ? { state: "idle" } : status} />
            {dirty && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setGames(saved);
                    setOpen(null);
                    setSwap(null);
                    setNote(null);
                    setStatus({ state: "idle" });
                  }}
                  className={secondary}
                >
                  Discard
                </button>
                <button
                  type="button"
                  disabled={busy || errors.length > 0}
                  onClick={() => (games.length || confirm("Save an empty schedule? Every game saved before is removed.")) && onSave()}
                  className={primary}
                >
                  Save schedule
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
