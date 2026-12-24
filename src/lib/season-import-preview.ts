/**
 * What the import's review step shows before anything is saved: the schedule as the season would have it, each bracket
 * filled in from the same rows the save sends, and what looks wrong. None of the flags blocks the import. Pure.
 */
import { venueLabel } from "./venue-label";
import type { DiagramGame } from "@/app/[org]/bracket-diagram";
import { describeSource, type BracketMatch } from "./games/brackets";
import { checkSchedule, describeIssue, type CheckMatch } from "./games/check-schedule";
import { clock, addDays, weekday } from "./games/dates";
import { diagramGames } from "./games/diagram";
import type { Game, Night, Setup } from "./games/season-build";
import { forfeitSummary, summarizeSets } from "./games/sets";
import type { Sport } from "./games/sports";
import type { Plan } from "./season-import";

export interface Flag {
  /** error = something is wrong; look = may well be right */
  level: "error" | "look";
  type: string;
  text: string;
}

export interface ImportView {
  setup: Setup;
  /** In the order shown; results[i] belongs to games[i] */
  games: Game[];
  results: string[];
  brackets: { name: string; games: DiagramGame[] }[];
  flags: Flag[];
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const monday = (d: string) => addDays(d, -((weekday(d) + 6) % 7));
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
/** The value seen most; the larger of two seen equally often */
const mode = (list: number[]) => [...Map.groupBy(list, (n) => n)].sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0]?.[0] ?? 0;
const off = (status: string) => status === "cancelled" || status === "postponed";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function schedule(plan: Plan) {
  const venue = new Map(plan.venues.map((v) => [v.key, venueLabel(v)]));
  const court = new Map(
    plan.courts.map((c) => [
      c.key,
      venueLabel(
        plan.venues.find((v) => v.key === c.venue),
        c.name,
      ),
    ]),
  );
  const placeOf = (g: Plan["games"][number]) => g.courtKey ?? g.venueKey ?? "";
  const label = (key: string) => court.get(key) ?? venue.get(key) ?? "";
  const rows = [...plan.games].sort(
    (a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || label(placeOf(a)).localeCompare(label(placeOf(b))),
  );
  const nights = [...Map.groupBy(rows, (g) => g.date)].map(
    ([date, list]): Night => ({
      dayId: date,
      date,
      slots: [...new Set(list.map((g) => g.time))].sort().map((t) => ({ id: t, time: t })),
      places: [...new Set(list.map(placeOf))]
        .filter(Boolean)
        .sort((a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }))
        .map((key) => ({ key, courtId: court.has(key) ? key : null, label: label(key) })),
    }),
  );
  const setup: Setup = {
    teams: plan.teams.map((t) => ({ id: t.name, name: t.name })),
    nights,
    apart: [],
    requests: [],
  };
  const games = rows.map((g): Game => ({ night: g.date, slot: g.time, place: placeOf(g), home: g.home, away: g.away }));
  const results = rows.map((g) => {
    const result = g.forfeitWinner
      ? `${g.forfeitWinner === "home" ? g.away : g.home} forfeited`
      : g.sets.map((s) => `${s.home}-${s.away}`).join(", ") || (g.status === "scheduled" ? "" : g.status);
    return g.exhibition ? ["Exhibition", result].filter(Boolean).join(" · ") : result;
  });
  return { setup, games, results, rows };
}

function brackets(plan: Plan): ImportView["brackets"] {
  const save = plan.playoffs.save;
  if (!save) return [];
  const names = new Map(save.brackets.map((b) => [b.key, b.name]));
  const results = new Map(save.results.map((r) => [r.key, r]));
  const seats = new Map(save.expected.map((e) => [e.key, e]));
  const all: BracketMatch[] = save.matches.map((m) => ({
    key: m.key,
    bracket: m.bracket,
    part: m.part,
    round: m.round,
    position: m.position,
    home: m.home_source,
    away: m.away_source,
    format: { kind: m.format, sets: m.sets },
    ...(m.if_necessary && { ifNecessary: true }),
  }));
  const courtName = new Map(
    plan.courts.map((c) => [
      c.key,
      venueLabel(
        plan.venues.find((v) => v.key === c.venue),
        c.name,
      ),
    ]),
  );
  const venueName = new Map(plan.venues.map((v) => [v.key, venueLabel(v)]));
  const rows = save.matches.map((m) => {
    const home = seats.get(m.key)?.home ?? m.home_team_id;
    const away = seats.get(m.key)?.away ?? m.away_team_id;
    const r = results.get(m.key);
    const format = { kind: m.format, sets: m.sets };
    const sum = r && (r.forfeit_winner ? forfeitSummary(r.forfeit_winner, format) : summarizeSets(r.sets, format));
    return {
      bracket: m.bracket,
      bracket_key: m.key,
      part: m.part,
      bracket_round: m.round,
      position: m.position,
      home_team_id: home,
      away_team_id: away,
      home_source: m.home_source,
      away_source: m.away_source,
      home_sets: sum?.homeSets ?? null,
      away_sets: sum?.awaySets ?? null,
      winner_team_id: sum?.winner ? (sum.winner === "home" ? home : away) : null,
      status: r?.status ?? "scheduled",
      if_necessary: m.if_necessary,
      starts_at: m.plays_on ? `${m.plays_on}T${m.time}` : null,
      court: (m.court_id ? courtName.get(m.court_id) : venueName.get(m.venue ?? "")) ?? null,
    };
  });
  return save.brackets.map((b) => ({
    name: b.name,
    games: diagramGames(
      rows.filter((r) => r.bracket === b.key),
      {
        team: (id) => id,
        source: (s) => describeSource(s, all, names, b.key, [...new Set(plan.teams.flatMap((t) => t.division ?? []))]),
        when: (r) => (r.starts_at ? `${day(r.starts_at.slice(0, 10))}, ${clock(r.starts_at.slice(11))}` : null),
        court: (r) => r.court,
      },
    ),
  }));
}

/** Clashes in the games that are on. */
function clashes(setup: Setup, games: Game[], rows: Plan["games"]): Flag[] {
  const on = games.filter((_, i) => !off(rows[i].status));
  const weeks = [...new Set(on.map((g) => monday(g.night)))].sort();
  const matches: CheckMatch[] = on.map((g, i) => ({
    id: String(i),
    round: weeks.indexOf(monday(g.night)) + 1,
    date: g.night,
    time: g.slot,
    court: g.place || null,
    home: g.home,
    away: g.away,
  }));
  const perWeek = new Map<string, number>();
  for (const g of on)
    for (const t of [g.home, g.away]) perWeek.set(`${monday(g.night)}|${t}`, (perWeek.get(`${monday(g.night)}|${t}`) ?? 0) + 1);
  // Leagues that play twice a week aren't told about it every week
  const once = median([...perWeek.values()]) === 1;
  return checkSchedule(matches)
    .filter((i) => i.kind !== "team_twice_in_round" || once)
    .map((i) => {
      const hit = i.matchIds.map((id) => on[Number(id)]);
      const when = [...new Set(hit.map((g) => day(g.night)))].join(" and ");
      const who = i.kind === "court_double_booked" ? ` ${hit.map((g) => `${g.home} vs ${g.away}`).join(", ")}.` : "";
      return { level: i.level === "error" ? "error" : "look", type: i.kind, text: `${describeIssue(i)} (${when})${who}` };
    });
}

function uneven(setup: Setup, games: Game[], rows: Plan["games"]): Flag[] {
  const on = games.filter((_, i) => !off(rows[i].status) && !rows[i].exhibition);
  const flags: Flag[] = [];
  const count = new Map(setup.teams.map((t) => [t.id, on.filter((g) => g.home === t.id || g.away === t.id).length]));
  const usualGames = median(setup.teams.map((t) => count.get(t.id)!));
  for (const t of setup.teams) {
    const n = count.get(t.id)!;
    if (usualGames - n >= 2 && n < usualGames * 0.8)
      flags.push({ level: "look", type: "few_games", text: `${t.name} has ${plural(n, "game")}; most teams have ${usualGames}.` });
  }
  const weeks = [...Map.groupBy(on, (g) => monday(g.night))];
  const usual = mode(weeks.map(([, list]) => list.length));
  for (const [week, list] of weeks) {
    if (list.length < usual)
      flags.push({
        level: "look",
        type: "short_week",
        text: `The week of ${day(week)} has ${plural(list.length, "game")}; most weeks have ${usual}.`,
      });
  }
  return flags;
}

/** Past the usual winning score a set ends by two (or one, at a cap), so a wider margin can't happen. */
function scores(sport: Sport, rows: Plan["games"]): Flag[] {
  if (sport.scoring !== "sets") return [];
  const flags: Flag[] = [];
  const at = (n: number) => rows.flatMap((g) => (g.sets[n] ? [Math.max(g.sets[n].home, g.sets[n].away)] : []));
  const target = Array.from({ length: Math.max(0, ...rows.map((g) => g.sets.length)) }, (_, n) => {
    const won = at(n);
    const usual = mode(won);
    return won.length >= 5 && won.filter((x) => x === usual).length >= won.length * 0.4 ? usual : null;
  });
  for (const g of rows) {
    g.sets.forEach((s, n) => {
      const t = target[n];
      if (t && Math.max(s.home, s.away) > t && Math.abs(s.home - s.away) > 2)
        flags.push({
          level: "error",
          type: "score",
          text: `${g.home} vs ${g.away} (${day(g.date)}): set ${n + 1} reads ${s.home}-${s.away}, but sets are usually to ${t}.`,
        });
    });
  }
  return flags;
}

const WHY = {
  cancelled: "it's cancelled or postponed",
  no_bracket: "the league has no bracket picked for it",
  skipped: "you chose to leave that bracket's scores out",
  misfit: "it doesn't fit an open game in its bracket",
};

function playoffs(plan: Plan): Flag[] {
  const { leftOut, notes, seeding, standings, seeds, seats } = plan.playoffs;
  const flags = leftOut.map(
    (g): Flag => ({
      level: g.why === "misfit" ? "error" : "look",
      type: g.why === "misfit" ? "playoff_misfit" : "left_out",
      text: `${g.bracket}: ${g.home} vs ${g.away} (line ${g.line}) is left out because ${WHY[g.why]}.`,
    }),
  );
  flags.push(...notes.map((text): Flag => ({ level: "look", type: "bracket", text })));
  if (seeding === "games") {
    const moved = seeds.flatMap((t, i) =>
      t && standings[i] !== t
        ? [
            seats
              ? `${t} is ${seats[i]} but stands ${seats[standings.indexOf(t)]}`
              : `${t} is seed ${i + 1} but stands ${standings.indexOf(t) + 1}`,
          ]
        : [],
    );
    flags.push({
      level: "look",
      type: "seeds",
      text: `The standings don't match who played whom, so the seeds come from the games: ${moved.join("; ")}.`,
    });
  }
  return flags;
}

export function importView(plan: Plan, sport: Sport): ImportView {
  const { setup, games, results, rows } = schedule(plan);
  const ofPlayoffs = new Set(plan.playoffs.warnings.map((w) => `${w.line} ${w.message}`));
  const flags = [
    ...clashes(setup, games, rows),
    ...uneven(setup, games, rows),
    ...playoffs(plan),
    ...scores(
      sport,
      rows.filter((g) => !g.exhibition),
    ),
    // The file's other warnings; shared courts are already a clash above
    ...plan.warnings
      .filter((w) => !ofPlayoffs.has(`${w.line} ${w.message}`) && !w.message.startsWith("Same venue and time"))
      .map((w): Flag => ({ level: "look", type: "file", text: `Line ${w.line}: ${w.message}` })),
  ].sort((a, b) => Number(a.level === "look") - Number(b.level === "look"));
  return { setup, games, results, brackets: brackets(plan), flags };
}
