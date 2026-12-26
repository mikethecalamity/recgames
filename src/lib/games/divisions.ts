/** Divisions in a season (docs/spec/divisions.md): which team is in which, and what that means for the standings. Pure. */

import { slugify } from "../slug";

export interface Division {
  id: string;
  name: string;
}

/** A season with divisions on. Null everywhere stands for a season without. */
export interface Divisions {
  /** In the season's order, two or more */
  list: Division[];
  /** Each team's; null while it has none */
  of: Map<string, string | null>;
  /** Games between two divisions count in the standings */
  counts: boolean;
}

/** What ?division= is for each, in order: its name, or its number when that's no use in an address (or is taken). */
export function divisionKeys(list: Division[]): string[] {
  const names = list.map((d) => slugify(d.name));
  return names.map((n, i) => (n && names.indexOf(n) === i && !/^\d+$/.test(n) ? n : String(i + 1)));
}

/** Both teams' divisions by name when they differ: what a cross-division game says under each team. */
export const divisionNames = (d: Divisions | null, home: string | null, away: string | null): { home: string; away: string } | null => {
  if (!crossDivision(d, home, away)) return null;
  const name = (team: string) => d!.list.find((x) => x.id === d!.of.get(team))?.name ?? "";
  return { home: name(home!), away: name(away!) };
};

/** A game between teams of two different divisions. */
export const crossDivision = (d: Divisions | null, home: string | null, away: string | null): boolean => {
  const [a, b] = [home && d?.of.get(home), away && d?.of.get(away)];
  return !!a && !!b && a !== b;
};

/** The games as the standings take them: one between divisions is like an exhibition when the season leaves those out. */
export const asCounted = <
  T extends { home_team_id: string | null; away_team_id: string | null; bracket_id?: string | null; exhibition?: boolean },
>(
  d: Divisions | null,
  rows: T[],
): T[] =>
  !d || d.counts
    ? rows
    : rows.map((r) => (!r.bracket_id && crossDivision(d, r.home_team_id, r.away_team_id) ? { ...r, exhibition: true } : r));

/** Each division's name and number of teams, in order. */
export const divisionSizes = (d: Divisions | null) =>
  d && d.list.map((x) => ({ name: x.name, teams: [...d.of.values()].filter((id) => id === x.id).length }));

/** The teams a standings table is for: one table each division (then any teams without one), or one for them all. */
export function groups<T extends { id: string }>(d: Divisions | null, teams: T[]): { division: Division | null; teams: T[] }[] {
  if (!d) return [{ division: null, teams }];
  const none = teams.filter((t) => !d.of.get(t.id));
  return [
    ...d.list.map((division) => ({ division, teams: teams.filter((t) => d.of.get(t.id) === division.id) })),
    ...(none.length ? [{ division: null, teams: none }] : []),
  ];
}
