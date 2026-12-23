interface Name {
  team_id: string;
  first_name: string;
  last_name: string;
  is_captain: boolean;
}

/** Each team's captains for the schedule, "Ashley" or "Ashley, Sam": a last initial only when two captains share a first name. */
export function captainNames(roster: Name[]): Map<string, string> {
  const captains = roster.filter((p) => p.is_captain && p.first_name.trim());
  const first = (p: Name) => p.first_name.trim();
  const key = (p: Name) => first(p).toLowerCase();
  const label = (p: Name) => {
    const shared = captains.filter((c) => key(c) === key(p)).length > 1;
    const initial = p.last_name.trim().charAt(0).toUpperCase();
    return shared && initial ? `${first(p)} ${initial}.` : first(p);
  };
  return new Map(
    [...Map.groupBy(captains, (p) => p.team_id)].map(([team, list]) => [
      team,
      list
        .map(label)
        .sort((a, b) => a.localeCompare(b))
        .join(", "),
    ]),
  );
}
