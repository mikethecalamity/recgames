/**
 * A whole invented season in a headerless file: 8 teams, 14 weeks of 5 sets that all count, a double-elimination
 * Toilet Bowl for seeds 4-8 and Finals for seeds 1-3 plus its winner. The SQL it would save is kept as a database
 * test (supabase/test/import_playoffs*.test.sql), so `npm run db:test` runs it through the real import_season.
 */
import { describe, expect, it } from "vitest";
import { buildBrackets, resolveBrackets, type BracketMatch, type MatchOutcome } from "./games/brackets";
import { parsePlayoffs, toBracketDefs } from "./games/playoffs";
import { sportOf } from "./games/sports";
import { importPayload, planImport, type Answers } from "./season-import";

// Strongest first
const TEAMS = [
  "Net Ninjas (Sam P)",
  "Joe's Bakery",
  "Ace & Ace & Ace",
  "Dig It (Lee)",
  "Set Point (Bo)",
  "Block Party",
  "Sand Crabs (Ana)",
  "Volley Llamas",
];
const rank = (t: string) => TEAMS.indexOf(t);

const bracket = (key: string, name: string, over: object) => ({
  key,
  name,
  thirdPlace: false,
  reset: false,
  perDivision: false,
  schedule: { dates: [], startTime: "18:30", minutesPerSet: 15 },
  ...over,
});
const CONFIG = [
  bracket("toilet-bowl", "Toilet Bowl", {
    kind: "double",
    size: 5,
    reset: true,
    seeds: [4, 5, 6, 7, 8].map((seed) => ({ kind: "seed", seed })),
    format: { all: { kind: "best_of", sets: 1 } },
  }),
  bracket("finals", "Finals", {
    kind: "single",
    size: 4,
    seeds: [...[1, 2, 3].map((seed) => ({ kind: "seed", seed })), { kind: "championOf", bracket: "toilet-bowl" }],
    format: { byRound: { W1: { kind: "best_of", sets: 3 }, W2: { kind: "best_of", sets: 5 } } },
  }),
];

const date = (week: number) => new Date(Date.UTC(2026, 0, 6 + week * 7)).toISOString().slice(0, 10);

/** A line: the winner's sets first as the file would have them, turned round when the winner is listed second */
function line(day: string, time: string, court: number, type: string, a: string, b: string, winnerFirst: string[]) {
  const flip = rank(a) > rank(b);
  const sets = winnerFirst.map((s) => (flip ? s.split("-").reverse().join("-") : s));
  return [day, time, `Court ${court}`, type, a, b, ...sets, ...Array(5 - sets.length).fill("")].join(",");
}

function regularSeason() {
  const rows: string[] = [];
  const order = [...TEAMS];
  for (let week = 0; week < 14; week++) {
    for (let g = 0; g < 4; g++) {
      const pair = [order[g], order[7 - g]];
      if ((week + g) % 2) pair.reverse();
      // The stronger team takes four sets of five
      rows.push(
        line(date(week), g < 2 ? "18:30" : "19:45", (g % 2) + 1, "Match", pair[0], pair[1], ["25-17", "25-19", "18-25", "25-21", "15-9"]),
      );
    }
    order.splice(1, 0, order.pop()!);
  }
  return rows;
}

/** Plays the configured brackets: the stronger team wins, except the game `upset` names */
function playoffRows(upsets: string[]) {
  const built = buildBrackets(toBracketDefs(parsePlayoffs(CONFIG)));
  const results = new Map<string, MatchOutcome>();
  const rows: string[] = [];
  let n = 0;
  const play = (m: BracketMatch, week: number) => {
    const s = resolveBrackets(built, TEAMS, results).get(m.key)!;
    if (!s.needed) {
      // A reset that isn't played: the first final stands for it
      results.set(m.key, results.get("toilet-bowl:F1")!);
      return true;
    }
    if (!s.home || !s.away) return false;
    const [strong, weak] = rank(s.home) < rank(s.away) ? [s.home, s.away] : [s.away, s.home];
    const winner = upsets.includes(m.key) ? weak : strong;
    results.set(m.key, { winner, loser: winner === strong ? weak : strong });
    const sets = Array(Math.ceil(m.format.sets / 2)).fill("25-20");
    const time = `${18 + Math.floor(n / 6)}:${String((n++ % 6) * 10).padStart(2, "0")}`;
    const [a, b] = n % 2 ? [s.home, s.away] : [s.away, s.home];
    const shown = a === winner ? sets : sets.map(() => "20-25");
    rows.push(
      [
        date(week),
        time,
        "Court 1",
        m.bracket === "finals" ? "Finals" : "Toilet Bowl",
        a,
        b,
        ...shown,
        ...Array(5 - sets.length).fill(""),
      ].join(","),
    );
    return true;
  };
  for (const [key, week] of [
    ["toilet-bowl", 14],
    ["finals", 15],
  ] as const) {
    const waiting = built.filter((m) => m.bracket === key);
    while (waiting.length)
      waiting.splice(
        waiting.findIndex((m) => play(m, week)),
        1,
      );
  }
  return rows;
}

const plan = (rows: string[], answers: Answers = {}, config: unknown = CONFIG) =>
  planImport({
    scheduleCsv: rows.join("\n"),
    teamsCsv: "",
    answers: { venues: { "": "new" }, venueName: "Northside Gym", ...answers },
    sport: sportOf("volleyball"),
    leagueFormat: { kind: "best_of", sets: 5 },
    venues: [],
    players: [],
    playoffs: config,
    tiebreakers: ["set_pct", "head_to_head", "point_pct"],
    today: "2026-12-21",
  });

/** The database test for one payload: standings (sets won), both brackets and the champion */
function sqlTest(payload: unknown, toiletWinner: string, resetPlayed: boolean, finalists: string[]) {
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
  return `-- Written by src/lib/season-import-playoffs.test.ts from an invented season. Don't edit by hand. Rolled back at the end.
begin;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'org@example.com');
insert into organizations (id, slug, name) values ('a0000000-0000-0000-0000-000000000001', 'sandbar', 'Sandbar');
insert into leagues (id, org_id, is_main, slug, name)
  values ('10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', true, 'sandbar', 'Sandbar');
insert into org_admins (org_id, user_id, role) values ('a0000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-0000-0000-00000000000a"}', true);
set local role authenticated;
select import_season('10000000-0000-0000-0000-000000000001', $season$${JSON.stringify(payload)}$season$);
reset role;

create function pg_temp.id(p_name text) returns uuid language sql as $$ select id from teams where name = p_name $$;
do $$
declare
  got text;
begin
  select string_agg(t.name, '|' order by s.won desc) into got from teams t join lateral (
    select sum(case when m.home_team_id = t.id then m.home_sets else m.away_sets end) as won from matches m
    where m.bracket_id is null and t.id in (m.home_team_id, m.away_team_id)) s on true;
  if got <> ${q(TEAMS.join("|"))} then raise exception 'standings: %', got; end if;
  if (select count(*) from matches where bracket_id is null and result_status = 'confirmed' and home_sets + away_sets = 5) <> 56 then
    raise exception 'regular season';
  end if;
  -- Toilet Bowl: its winner, whether the second final was played, and every needed game has a winner
  if (select winner_team_id from matches where bracket_key = 'toilet-bowl:${resetPlayed ? "F2" : "F1"}') is distinct from pg_temp.id(${q(toiletWinner)}) then
    raise exception 'toilet bowl winner';
  end if;
  if (select result_status from matches where bracket_key = 'toilet-bowl:F2') <> '${resetPlayed ? "confirmed" : "none"}' then
    raise exception 'second final';
  end if;
  if exists (select 1 from matches where bracket_id is not null and not if_necessary and winner_team_id is null) then
    raise exception 'unplayed bracket game';
  end if;
  if (select count(*) from matches where bracket_key like 'finals:W1-%' and pg_temp.id(${q(toiletWinner)}) in (home_team_id, away_team_id)) <> 1 then
    raise exception 'the toilet bowl winner is not in the finals';
  end if;
  if (select array[home_team_id, away_team_id] from matches where bracket_key = 'finals:W2-1')
       <> array[pg_temp.id(${q(finalists[0])}), pg_temp.id(${q(finalists[1])})]
    or (select winner_team_id from matches where bracket_key = 'finals:W2-1') <> pg_temp.id(${q(TEAMS[0])}) then
    raise exception 'champion';
  end if;
  if (select status from events) <> 'complete' or (select archived_at from seasons) is null then raise exception 'not in past seasons'; end if;
end $$;
rollback;
`;
}

describe("a whole season with playoffs", () => {
  for (const [file, upsets, toiletWinner, resetPlayed] of [
    ["import_playoffs", [], TEAMS[3], false],
    ["import_playoffs_reset", ["toilet-bowl:F1", "toilet-bowl:F2"], TEAMS[4], true],
  ] as const) {
    it(`fills both brackets${resetPlayed ? " through the second final" : ""}`, async () => {
      const p = plan([...regularSeason(), ...playoffRows([...upsets])]);
      expect(p.errors).toEqual([]);
      expect(p.warnings).toEqual([]);
      expect(p.ready).toBe(true);
      expect(p.format).toEqual({ kind: "fixed", sets: 5 });
      expect(p.columns!.map((c) => c.role)).toEqual(["date", "time", "court", "type", "home", "away", "set", "set", "set", "set", "set"]);
      expect(p.teams.map((t) => t.name).sort()).toEqual([...TEAMS].sort());
      expect(p.weeks).toBe(14);
      expect(p.playoffs.seeding).toBe("standings");
      expect(p.playoffs.summary.map((b) => b.champion)).toEqual([toiletWinner, TEAMS[0]]);
      const final = p.playoffs.save!.expected.find((e) => e.key === "finals:W2-1")!;
      const sql = sqlTest(importPayload(p, "Spring 2026", "spring-2026"), toiletWinner, resetPlayed, [final.home!, final.away!]);
      await expect(sql).toMatchFileSnapshot(`../../supabase/test/${file}.test.sql`);
    });
  }

  it("offers seeds from the games when the standings don't fit, or leaves the bracket out", () => {
    // Seeds 6 and 7 changed places in real life
    const swapped = [...TEAMS];
    [swapped[5], swapped[6]] = [swapped[6], swapped[5]];
    const rows = playoffRows([]).map((r) => r.replaceAll(TEAMS[5], "#").replaceAll(TEAMS[6], TEAMS[5]).replaceAll("#", TEAMS[6]));
    const asked = plan([...regularSeason(), ...rows]);
    expect(asked.ready).toBe(false);
    const fit = asked.playoffs.questions.find((q) => q.key === "fit:toilet-bowl")!;
    expect(fit.options.map((o) => o.value)).toContain("skip");
    expect(fit.options.map((o) => o.value)).toEqual(["seeds", "skip"]);
    const used = plan([...regularSeason(), ...rows], { brackets: { "fit:toilet-bowl": "seeds" } });
    expect(used.ready).toBe(true);
    expect(used.playoffs.seeding).toBe("games");
    expect(used.playoffs.summary[0].champion).toBe(TEAMS[3]);
    const without = plan([...regularSeason(), ...rows], { brackets: { "fit:toilet-bowl": "skip", "fit:finals": "skip" } });
    expect(without.ready).toBe(true);
    expect(without.playoffs.save).toBeNull();
  });

  it("reads round names as games of one bracket, and takes winner-only rows", () => {
    const rows = playoffRows([]);
    const finals = rows.filter((r) => r.includes(",Finals,"));
    const renamed = rows.map((r) => (finals.slice(0, 2).includes(r) ? r.replace(",Finals,", ",Semifinals,") : r));
    const p = plan([...regularSeason(), ...renamed]);
    expect([p.playoffs.questions, p.playoffs.missing, p.warnings, p.ready]).toEqual([[], [], [], true]);
    expect(p.playoffs.summary.map((b) => b.champion)).toEqual([TEAMS[3], TEAMS[0]]);

    const bare = renamed.map((r) => {
      if (!/Toilet|Finals|Semi/.test(r)) return r;
      const cells = r.split(",");
      return [...cells.slice(0, 6), cells[6] === "25-20" ? "1-0" : "0-1", "", "", "", ""].join(",");
    });
    const w = plan([...regularSeason(), ...bare]);
    expect([w.ready, w.warnings, w.winnerOnly]).toEqual([true, [], finals.length + 8]);
    expect(w.playoffs.summary.map((b) => b.champion)).toEqual([TEAMS[3], TEAMS[0]]);
    expect(importPayload(w, "S", "s").playoffs!.results.every((r) => r.sets.length === 1)).toBe(true);
  });

  it("works out semifinals when a bracket's games share its name, and files 'Gold Semifinals' under Gold", () => {
    const four = (key: string, name: string, from: number) =>
      bracket(key, name, {
        kind: "single",
        size: 4,
        seeds: [0, 1, 2, 3].map((i) => ({ kind: "seed", seed: from + i })),
        format: { all: { kind: "best_of", sets: 3 } },
      });
    const config = [four("gold", "Gold", 1), four("silver", "Silver", 5)];
    const rows = (semi: string, final: string) =>
      [0, 4].flatMap((from, i) => {
        const [a, b, c, d] = TEAMS.slice(from, from + 4);
        const name = i ? "Silver" : "Gold";
        const at = (time: string, court: number, type: string, x: string, y: string) =>
          line("2026-04-21", time, court, type, x, y, ["25-20", "25-20"]);
        return [
          at("18:30", i * 2 + 1, name + semi, a, d),
          at("18:30", i * 2 + 2, name + semi, b, c),
          at("19:30", i + 1, name + final, a, b),
        ];
      });
    for (const [semi, final] of [
      ["", ""],
      [" Semifinals", " Finals"],
      [" Semifinals", ""],
      [" Finals", " Finals"],
      [" - Semis", " Championship"],
    ]) {
      const p = plan([...regularSeason(), ...rows(semi, final)], {}, config);
      expect([p.playoffs.questions, p.playoffs.missing, p.warnings, p.ready], semi + final).toEqual([[], [], [], true]);
      expect(p.playoffs.summary.map((b) => b.champion)).toEqual([TEAMS[0], TEAMS[4]]);
    }
  });

  it("warns when a bracket is left without its final, or its second final has no first", () => {
    const rows = playoffRows([]);
    const unfinished = plan([...regularSeason(), ...rows.slice(0, -1)]);
    expect(unfinished.warnings.map((w) => w.message).join()).toContain("Finals has no champion");
    const reset = playoffRows(["toilet-bowl:F1", "toilet-bowl:F2"]);
    const toilet = reset.filter((r) => r.includes("Toilet"));
    const noFirst = plan([...regularSeason(), ...reset.filter((r) => r !== toilet.at(-2))]);
    expect(noFirst.warnings.length).toBeGreaterThan(0);
  });

  it("asks who was seeded where when two teams finished level and the games don't say", () => {
    // Two teams that only ever play each other and split: level on everything
    const level = ["2027-01-05,18:30,1,Match,Ants,Bees,25-20,20-25,,,", "2027-01-12,18:30,1,Match,Bees,Ants,25-20,20-25,,,"];
    const config = [
      bracket("finals", "Finals", {
        kind: "single",
        size: 2,
        seeds: [1, 2].map((seed) => ({ kind: "seed", seed })),
        format: { all: { kind: "best_of", sets: 3 } },
      }),
    ];
    const only = plan([...level, "2027-01-19,18:30,1,Finals,Ants,Bees,25-20,25-20,,,"], {}, config);
    expect(only.playoffs.questions).toEqual([]);
    expect(only.playoffs.summary[0].champion).toBe("Ants");
  });

  it("asks when a level finish decides who was in a bracket the file doesn't show", () => {
    const set = (a: string, b: string, i: number, score = "25-20,25-20") => `2026-01-${10 + i},19:00,1,Match,${a},${b},${score},,,`;
    const games = [
      ["Ants", "Bees", "25-20,20-25"],
      ["Ants", "Cats"],
      ["Ants", "Dogs"],
      ["Ants", "Eels"],
      ["Bees", "Cats"],
      ["Bees", "Dogs"],
      ["Bees", "Eels"],
      ["Cats", "Dogs"],
      ["Cats", "Eels"],
      ["Dogs", "Eels"],
    ];
    // Cats beat everyone below; Ants and Bees are level at the top, so put a clear winner above them
    const rows = [
      ...games.map(([a, b, score], i) => set(a, b, i, score)),
      ...["Ants", "Bees", "Cats", "Dogs", "Eels"].map((t, i) => set("Yaks", t, 10 + i)),
      "2026-02-02,18:30,1,Plate,Dogs,Eels,25-20,25-20,,,",
    ];
    const two = (key: string, name: string, from: number) =>
      bracket(key, name, {
        kind: "single",
        size: 2,
        seeds: [from, from + 1].map((seed) => ({ kind: "seed", seed })),
        format: { all: { kind: "best_of", sets: 3 } },
      });
    const config = [two("gold", "Gold", 1), two("plate", "Plate", 5)];
    const asked = plan(rows, {}, config);
    expect(asked.ready).toBe(false);
    expect(asked.playoffs.questions).toMatchObject([{ key: "tie:2", choice: null }]);
    const value = asked.playoffs.questions[0].options[1].value;
    expect(plan(rows, { brackets: { "tie:2": value } }, config).ready).toBe(true);
  });

  it("says so when the league has no bracket by that name", () => {
    const p = plan([...regularSeason(), ...playoffRows([])], {}, []);
    expect(p.ready).toBe(true);
    expect(p.playoffs.missing).toEqual(["Toilet Bowl", "Finals"]);
    expect(p.playoffs.save).toBeNull();
  });
});
