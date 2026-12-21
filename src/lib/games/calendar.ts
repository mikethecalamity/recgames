/** An iCalendar (RFC 5545) feed of a team's games. Times are written in UTC, so daylight saving needs no zone rules. Pure. */

export interface CalendarEvent {
  /** Stays the same when the game moves, so calendars update it instead of adding another */
  uid: string;
  /** An instant (ISO), or a date (YYYY-MM-DD) for a game with no time yet: an all-day event */
  start: string;
  minutes: number;
  summary: string;
  location?: string;
  description?: string;
  url?: string;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
}

const escapeText = (s: string) =>
  s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\u0000-\u001f\u007f]/g, " ");

/** Lines are at most 75 bytes; the rest continues on lines starting with a space. Never splits a character. */
export function foldLine(line: string): string {
  const bytes = new TextEncoder();
  let out = "";
  let used = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    if (used + n > 75) {
      out += "\r\n ";
      used = 1;
    }
    out += ch;
    used += n;
  }
  return out;
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");
const day = (date: string) => date.replace(/-/g, "");

export function toCalendar(name: string, timeZone: string, events: CalendarEvent[], now: Date): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RecGames//Team calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    `X-WR-TIMEZONE:${timeZone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    const allDay = e.start.length === 10;
    const start = new Date(e.start);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${stamp(now)}`,
      ...(allDay
        ? [`DTSTART;VALUE=DATE:${day(e.start)}`]
        : [`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + e.minutes * 60_000))}`]),
      `SUMMARY:${escapeText(e.summary)}`,
      ...(e.location ? [`LOCATION:${escapeText(e.location)}`] : []),
      ...(e.description ? [`DESCRIPTION:${escapeText(e.description)}`] : []),
      ...(e.url ? [`URL:${e.url}`] : []),
      `STATUS:${e.status}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
