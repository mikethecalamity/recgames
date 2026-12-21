/**
 * Holds files (photos) across a reload in this browser, for when RecGames is updated
 * while a page full of unsaved photos is open. Uses IndexedDB because photos are too
 * big for sessionStorage. Everything here fails quietly: it's a convenience.
 */
const DB = "recgames";
const STORE = "drafts";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function storeFiles(key: string, value: unknown): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ value, at: Date.now() }, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // private browsing or storage blocked: nothing kept
  }
}

/** Reads and removes what was stored (ignored if it's more than an hour old). */
export async function takeFiles<T>(key: string): Promise<T | null> {
  try {
    const db = await open();
    const saved = await new Promise<{ value: T; at: number } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        store.delete(key);
        resolve(req.result);
      };
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return saved && Date.now() - saved.at < 60 * 60_000 ? saved.value : null;
  } catch {
    return null;
  }
}
