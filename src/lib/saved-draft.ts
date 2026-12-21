/**
 * Keeps a long form's work in this browser tab across a reload. Used when a server
 * call fails because RecDraft was updated while the page was open (the old page's
 * actions no longer exist) or the connection dropped: save, reload, pick up again.
 */
export function saveDraft(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked: nothing to keep
  }
}

/** Reads and removes a saved draft. */
export function takeDraft<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return null;
    sessionStorage.removeItem(key);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export const RELOAD_MESSAGE =
  "RecDraft was just updated (or the connection dropped) while this page was open. Reload to pick up where you left off; your import is kept.";

/** Next's redirect() after a successful action arrives as a thrown error; let it through. */
export function isRedirect(e: unknown): boolean {
  return !!e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");
}
