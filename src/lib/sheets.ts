import { unstable_cache } from "next/cache";
import { sheetCsvUrl } from "./sheet-html";

const MAX_BYTES = 1_000_000;
const allowed = (url: URL) =>
  url.protocol === "https:" && !url.port && (url.hostname === "docs.google.com" || url.hostname.endsWith(".googleusercontent.com"));

/** A published sheet's CSV straight from Google; null when it isn't published. Throws on anything else. */
export async function fetchSheet(address: string): Promise<string | null> {
  if (sheetCsvUrl(address) !== address) throw new Error("Not a published sheet");
  const signal = AbortSignal.timeout(8000);
  let url = new URL(address);
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(url, { redirect: "manual", cache: "no-store", signal });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) {
      await res.body?.cancel();
      url = new URL(next, url);
      if (url.hostname === "accounts.google.com") return null; // asks to sign in: not public
      if (!allowed(url)) throw new Error("Redirected away from Google Sheets");
      continue;
    }
    if (res.status === 404 || res.status === 410) return null;
    if (!res.ok || !res.body) throw new Error(`Google answered ${res.status}`);
    if (!res.headers.get("content-type")?.startsWith("text/csv")) throw new Error("Not a CSV");
    let size = 0;
    let text = "";
    const decoder = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error("The sheet is too big");
      text += decoder.decode(chunk, { stream: true });
    }
    return text + decoder.decode();
  }
  throw new Error("Too many redirects");
}

/**
 * The same, kept for 5 minutes. After that a visitor still gets the kept copy while a new one is fetched, and when that
 * fails the kept copy stays. A sheet that's no longer published is taken down.
 */
export const cachedSheet = unstable_cache(fetchSheet, ["google-sheet"], { revalidate: 300 });
