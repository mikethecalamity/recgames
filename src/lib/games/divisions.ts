/** Divisions in a season (SPEC.md): which team is in which, and what that means for the standings. Pure. */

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

/** The teams a standings table is for: one table each division (then any teams without one), or one for them all. */
export function groups<T extends { id: string }>(d: Divisions | null, teams: T[]): { division: Division | null; teams: T[] }[] {
  if (!d) return [{ division: null, teams }];
  const none = teams.filter((t) => !d.of.get(t.id));
  return [
    ...d.list.map((division) => ({ division, teams: teams.filter((t) => d.of.get(t.id) === division.id) })),
    ...(none.length ? [{ division: null, teams: none }] : []),
  ];
}
