import { unstable_cache } from "next/cache";
import { docBlocks, docPageUrl, fillDocs, type LoadDoc } from "./doc-html";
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

// Kept for 5 minutes. After that a visitor still gets the kept copy while a new one is fetched, and when that fails the
// kept copy stays. What's no longer published is taken down.
const cachedSheet = unstable_cache(fetchSheet, ["google-sheet"], { revalidate: 300 });
const cachedDoc = unstable_cache(fetchDoc, ["google-doc"], { revalidate: 300 });

/** What an admin typed, with its Google Docs and Sheets filled in. `fresh` asks Google now: an admin wants to see what they just changed. */
export async function fillGoogle(source: string, fresh = false): Promise<{ source: string; problems: string[] }> {
  const docs = await fillDocs(source, fresh ? fetchDoc : cachedDoc);
  const sheets = await fillSheets(docs.source, fresh ? fetchSheet : cachedSheet);
  return { source: sheets.source, problems: [...docs.problems, ...sheets.problems] };
}
