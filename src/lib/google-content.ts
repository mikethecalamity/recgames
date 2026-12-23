import { unstable_cache, updateTag } from "next/cache";
import { docBlocks, docPageUrl, fillDocs, type LoadDoc } from "./doc-html";
import { markdownToHtml } from "./markdown";
import { fillSheets, sheetCsvUrl, type LoadSheet } from "./sheet-html";

const allowed = (url: URL) =>
  url.protocol === "https:" && !url.port && (url.hostname === "docs.google.com" || url.hostname.endsWith(".googleusercontent.com"));

/** Something published, straight from Google; null when it isn't published. Throws on anything else. */
async function fetchGoogle(address: string, type: string, maxBytes: number): Promise<string | null> {
  const signal = AbortSignal.timeout(5000);
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(url, { redirect: "manual", cache: "no-store", signal });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) {
      await res.body?.cancel();
      url = new URL(next, url);
      if (url.hostname === "accounts.google.com") return null; // asks to sign in: not public
      if (!allowed(url)) throw new Error("Redirected away from Google Docs");
      continue;
    }
    if (res.status === 401 || res.status === 404 || res.status === 410) return null;
    if (!res.ok || !res.body) throw new Error(`Google answered ${res.status}`);
    if (!res.headers.get("content-type")?.startsWith(type)) throw new Error(`Not ${type}`);
    let size = 0;
    let text = "";
    const decoder = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > maxBytes) throw new Error("too big");
      text += decoder.decode(chunk, { stream: true });
    }
    return text + decoder.decode();
  }
  throw new Error("Too many redirects");
}

export const fetchSheet: LoadSheet = async (address) => {
  if (sheetCsvUrl(address) !== address) throw new Error("Not a published sheet");
  return fetchGoogle(address, "text/csv", 1_000_000);
};

export const fetchDoc: LoadDoc = async (address) => {
  if (docPageUrl(address) !== address) throw new Error("Not a published Doc");
  const page = await fetchGoogle(address, "text/html", 4_000_000); // about 200 KB of it is Google's own scripts
  return page === null ? null : docBlocks(page);
};

/** Something read from Google for a page. `at` is when the copy was made; null when there's no copy. */
type Source = { url: string; at: number | null; load: (url: string) => Promise<unknown> };
const tagOf = (url: string) => `google:${url}`;

/**
 * A copy kept for 5 minutes. After that a visitor still gets the kept copy while a new one is fetched, and when that fails
 * the kept copy stays. What's no longer published is taken down.
 */
const kept = <T>(load: (url: string) => Promise<T>, url: string) =>
  unstable_cache(async () => ({ value: await load(url), at: Date.now() }), ["google-copy", url], { revalidate: 300, tags: [tagOf(url)] })();

/** What an admin typed, as HTML, with its Google Docs and Sheets filled in. `fresh` asks Google now: an admin wants to see what they just changed. */
export async function fillGoogle(source: string, fresh = false) {
  const sources: Source[] = [];
  const from =
    <T>(load: (url: string) => Promise<T>) =>
    async (url: string): Promise<T> => {
      if (fresh) return load(url);
      const entry: Source = { url, at: null, load };
      sources.push(entry);
      const copy = await kept(load, url);
      entry.at = copy.at;
      return copy.value;
    };
  // Before Google's content goes in, so what's in a sheet is never read as Markdown
  const docs = await fillDocs(markdownToHtml(source), from(fetchDoc));
  const sheets = await fillSheets(docs.source, from(fetchSheet));
  return { source: sheets.source, problems: [...docs.problems, ...sheets.problems], sources };
}

/** Every Google Sheet and Doc these pages use, once each */
export async function googleSources(pages: string[]): Promise<Source[]> {
  const filled = await Promise.all(pages.map((source) => fillGoogle(source)));
  return [...new Map(filled.flatMap((f) => f.sources).map((s) => [s.url, s])).values()];
}

const REFRESH_EVERY = 30_000;
// shortcut: counts tries on one server only (a try that failed leaves no newer copy to go by), move to the database if Google complains
const lastTry = new Map<string, number>();

/** Replaces the kept copies these pages use with Google's latest. Server actions only. A copy stays until Google has answered. */
export async function refreshGoogle(pages: string[]): Promise<{ error?: string }> {
  const sources = await googleSources(pages);
  const now = Date.now();
  const due = sources.filter((s) => now - Math.max(s.at ?? -Infinity, lastTry.get(s.url) ?? -Infinity) >= REFRESH_EVERY);
  if (sources.length && !due.length) return { error: "That was checked less than 30 seconds ago. Try again soon." };
  const answered = await Promise.all(
    due.map(async ({ url, load }) => {
      lastTry.set(url, now);
      try {
        await load(url);
      } catch {
        return false;
      }
      updateTag(tagOf(url));
      return true;
    }),
  );
  return answered.every(Boolean) ? {} : { error: "Google didn't answer. Visitors still see the last copy." };
}
