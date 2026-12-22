/** The schedule checker's input, built from what the public season page has already read. Pure. */
import type { Game, Night, Setup } from "./season-build";

interface Row {
  day_id: string | null;
  court_id: string | null;
  venue_id?: string | null;
  starts_at: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  bracket_id: string | null;
  bracket_key: string | null;
}

/**
 * Regular-season games only. Nights, times and courts are the ones games actually use: a game with no night (which the
 * schedule doesn't list) or a bracket game doesn't count. Only ids, names and clock times come out.
 */
export function publicSetup({
  teams,
  hasDivisions,
  days,
  matches,
  courts,
  parks,
  timeZone,
}: {
  teams: { id: string; name: string; division_id: string | null }[];
  hasDivisions: boolean;
  days: { id: string; plays_on: string; is_blackout: boolean }[];
  matches: Row[];
  /** By court id */
  courts: Map<string, { name: string; venue: string }>;
  /** Venue names by id, for games at a park (no court) */
  parks: Map<string, string>;
  timeZone: string;
}): { setup: Setup; games: Game[] } {
  const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
  const open = new Set(days.filter((d) => !d.is_blackout).map((d) => d.id));
  const own = matches.filter((m) => !m.bracket_id && !m.bracket_key && open.has(m.day_id ?? ""));
  const manyVenues =
    new Set(own.map((m) => (m.court_id ? courts.get(m.court_id)?.venue : parks.get(m.venue_id ?? ""))).filter(Boolean)).size > 1;
  const placeOf = (m: Row) => {
    const court = m.court_id ? courts.get(m.court_id) : undefined;
    if (court) return { key: m.court_id!, courtId: m.court_id, label: manyVenues ? `${court.venue} ${court.name}` : court.name };
    const park = parks.get(m.venue_id ?? "");
    return park ? { key: `park:${m.venue_id}`, courtId: null, label: park } : null;
  };
  const games = own.map((m): Game => {
    const time = m.starts_at ? clock.format(new Date(m.starts_at)) : "";
    return {
      night: m.day_id!,
      slot: time,
      place: placeOf(m)?.key ?? "",
      home: m.home_team_id ?? "",
      away: m.away_team_id ?? "",
    };
  });
  const nights = days.flatMap((d): Night[] => {
    const here = own.filter((m) => m.day_id === d.id);
    if (!here.length) return [];
    const times = [...new Set(here.flatMap((m) => (m.starts_at ? [clock.format(new Date(m.starts_at))] : [])))].sort();
    const places = new Map(here.flatMap((m) => placeOf(m) ?? []).map((p) => [p.key, p]));
    return [
      {
        dayId: d.id,
        date: d.plays_on,
        slots: times.map((time) => ({ id: time, time })),
        places: [...places.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
      },
    ];
  });
  return {
    setup: {
      teams: teams.map((t) => ({ id: t.id, name: t.name, division: t.division_id })),
      hasDivisions,
      nights,
      apart: [],
      requests: [],
    },
    games,
  };
}
