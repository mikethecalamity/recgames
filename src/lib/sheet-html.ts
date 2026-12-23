import sanitizeHtml from "sanitize-html";
import { parseCsv } from "./csv";
import { attribute, decode, encode } from "./html-text";

// <template data-sheet="published Google Sheet link"> in an organization's own HTML: what's inside it, once per row.
// The result still goes through richText, which decides what may be shown.

const TEMPLATE = /<template\b(?=[^<>]*\sdata-sheet\s*=)([^<>]*)>([\s\S]*?)<\/template\s*>/gi;
const MAX_ROWS = 1000;
const MAX_SHEETS = 10;
/** Characters of template and values worked through for one page: every visit fills it in again */
const MAX_WORK = 2_000_000;
const FAILED = "<p>Couldn&#39;t load this data.</p>";

/** A sheet's CSV, or null when it isn't published. Throws when Google can't be reached. */
export type LoadSheet = (url: string) => Promise<string | null>;

/** The CSV address of a "Publish to web" link in either form, keeping its tab (gid); null for anything else. */
export function sheetCsvUrl(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const id = /^\/spreadsheets\/d\/e\/([\w-]+)\/pub(html)?\/?$/.exec(url.pathname)?.[1];
  if (url.protocol !== "https:" || url.host !== "docs.google.com" || url.username || !id) return null;
  const gid = url.searchParams.get("gid") ?? /\bgid=(\d+)/.exec(url.hash)?.[1];
  return `https://docs.google.com/spreadsheets/d/e/${id}/pub?${gid && /^\d+$/.test(gid) ? `gid=${gid}&` : ""}single=true&output=csv`;
}

function fillRows(template: string, csv: string, room: { left: number }): { html: string; problems: string[] } {
  const [header = [], ...rows] = parseCsv(csv);
  const columns = header.map((h) => h.trim());
  const missing = new Set<string>();
  const column = (written: string) => {
    const name = decode(written).trim();
    const i = name ? columns.indexOf(name) : -1;
    if (i < 0) missing.add(name);
    return i;
  };
  // Columns by number from here on: the parser would cut a name with "&" in two
  const numbered = template
    .replace(/\{\{([^{}<]*)\}\}/g, (_, name) => `{{${column(name)}}}`)
    .replace(
      /(\sdata-if(?:-empty)?\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gi,
      (_, start, a, b, c) => `${start}"${column(a ?? b ?? c)}"`,
    );

  const tokens = [...numbered.matchAll(/\{\{(\d+)\}\}/g)];

  const problems: string[] = [];
  if (missing.size) {
    const names = [...missing].map((m) => `"${m}"`).join(", ");
    problems.push(`The sheet has no column named ${names}. Its columns: ${columns.filter(Boolean).join(", ") || "none"}.`);
  }
  if (!rows.length) problems.push("The sheet has no rows under its column names.");
  if (rows.length > MAX_ROWS) problems.push(`Only the sheet's first ${MAX_ROWS.toLocaleString("en-US")} rows are shown.`);

  /** Whether an element's data-if or data-if-empty leaves it out. "-" means "not available": neither filled nor blank. */
  const leftOut = (attribs: Record<string, string>, row: string[]) => {
    const cell = (name: string) => (name in attribs ? (row[Number(attribs[name])] ?? "").trim() : null);
    const filled = cell("data-if");
    const blank = cell("data-if-empty");
    return filled === "" || filled === "-" || !!blank;
  };

  let html = "";
  for (const row of rows.slice(0, MAX_ROWS)) {
    room.left -= numbered.length;
    for (const [, i] of tokens) room.left -= row[Number(i)]?.length ?? 0;
    if (room.left < 0) {
      problems.push("That's too much to show: some rows were left out.");
      break;
    }
    const fill = (text: string, value: (s: string) => string) => text.replace(/\{\{(-?\d+)\}\}/g, (_, i) => value(row[Number(i)] ?? ""));
    html += sanitizeHtml(numbered, {
      // Everything stays for richText to judge; this only puts the values in, as text
      allowedTags: false,
      allowedAttributes: false,
      allowVulnerableTags: true,
      transformTags: {
        "*": (tagName, a) => ({ tagName, attribs: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, fill(v, (s) => s)])) }),
      },
      textFilter: (text) => fill(text, (s) => encode(s)),
      exclusiveFilter: (f) => leftOut(f.attribs, row),
    });
  }
  return { html, problems };
}

/** `source` with its sheet templates replaced by their rows. `problems` are for the admin; visitors only see that data is missing. */
export async function fillSheets(source: string, load: LoadSheet): Promise<{ source: string; problems: string[] }> {
  const found = [...source.matchAll(TEMPLATE)];
  if (!found.length) return { source, problems: [] };
  const problems: string[] = [];
  const loaded = new Map<string, Promise<string | null>>();
  const sheets = await Promise.all(
    found.map(async ([, attributes], i): Promise<{ csv: string } | { problem: string }> => {
      if (i >= MAX_SHEETS) return { problem: `Only ${MAX_SHEETS} sheets fit on one page.` };
      const url = sheetCsvUrl(attribute(attributes, "data-sheet"));
      if (!url)
        return {
          problem: "That isn't a published Google Sheet's link. In Google Sheets, use File > Share > Publish to web and paste that link.",
        };
      try {
        if (!loaded.has(url)) loaded.set(url, load(url));
        const csv = await loaded.get(url)!;
        return csv === null ? { problem: "That sheet isn't published. In Google Sheets, use File > Share > Publish to web." } : { csv };
      } catch (e) {
        const big = (e as Error).message === "too big";
        return { problem: big ? "That sheet is too big to show." : "Couldn't get that sheet from Google. Try again in a minute." };
      }
    }),
  );
  const room = { left: MAX_WORK };
  let out = "";
  let at = 0;
  found.forEach((m, i) => {
    const sheet = sheets[i];
    const r = "csv" in sheet ? fillRows(m[2], sheet.csv, room) : { html: FAILED, problems: [sheet.problem] };
    out += source.slice(at, m.index) + r.html;
    at = m.index + m[0].length;
    problems.push(...r.problems);
  });
  return { source: out + source.slice(at), problems: [...new Set(problems)] };
}
