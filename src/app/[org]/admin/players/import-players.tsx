"use client";

import { useRouter } from "next/navigation";

const card = "space-y-4 rounded-xl border border-neutral-200 p-4 sm:p-6 dark:border-neutral-800";
const button =
  "rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800";
import { useEffect, useRef, useState } from "react";
import { RELOADING } from "@/components/update-watcher";
import { ReloadNotice } from "@/components/reload-notice";
import { saveDraft, takeDraft } from "@/lib/saved-draft";
import { isContactMatch } from "@/lib/name-match";
import { ChangeRows } from "./change-rows";
import { importPlayers, previewImport, type ImportPreview } from "./actions";

/** CSV import page: choose a file or paste → preview what changes (and questions) → confirm. */
export function ImportPlayers({ slug, orgId }: { slug: string; orgId: string }) {
  const router = useRouter();
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Possible duplicates: line → existing slug ("same person") or "" ("new player"). */
  const [sameAs, setSameAs] = useState<Record<number, string>>({});
  /** Unticked changes: "<slug>|<change key>" */
  const [rejected, setRejected] = useState<Set<string>>(new Set());

  function reset() {
    setCsv(null);
    setPreview(null);
    setSameAs({});
    setRejected(new Set());
    setFileName("");
    setError(null);
  }

  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");

  const [stale, setStale] = useState(false);
  const draftKey = `import-players:${slug}`;
  type Saved = { csv: string; fileName: string; pasted: string; sameAs: Record<number, string>; rejected: string[] };

  /** A server call failed (usually RecGames was updated while the page was open): keep everything for after a reload. */
  function keepForReload(text = csv, name = fileName) {
    saveForReload(text, name);
    setStale(true);
    setBusy(false);
  }

  function saveForReload(text = csv, name = fileName) {
    if (text) saveDraft(draftKey, { csv: text, fileName: name, pasted, sameAs, rejected: [...rejected] } satisfies Saved);
  }

  // "RecGames was updated, Reload": save first so the import comes back
  const saveLatest = useRef(saveForReload);
  useEffect(() => {
    saveLatest.current = saveForReload;
  });
  useEffect(() => {
    const save = () => saveLatest.current();
    window.addEventListener(RELOADING, save);
    return () => window.removeEventListener(RELOADING, save);
  }, []);

  async function load(text: string, name: string, restore?: Saved) {
    reset();
    setBusy(true);
    setFileName(name);
    setCsv(text);
    try {
      const first = await previewImport(orgId, text);
      setPreview(first);
      if (restore) {
        // Recalculate with the saved answers, keeping every question on screen
        if (Object.keys(restore.sameAs).length) {
          const updated = await previewImport(orgId, text, restore.sameAs);
          setPreview({ ...updated, duplicates: first.duplicates });
        }
        setSameAs(restore.sameAs);
        setRejected(new Set(restore.rejected));
      }
    } catch {
      return keepForReload(text, name);
    }
    setBusy(false);
  }

  // Back after a reload: pick up the saved import (sessionStorage only exists in the browser)
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const saved = takeDraft<Saved>(draftKey);
    if (!saved) return;
    setPasted(saved.pasted);
    setPasting(!!saved.pasted);
    void load(saved.csv, saved.fileName, saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function choose(file: File | undefined) {
    if (file) await load(await file.text(), file.name);
  }

  async function confirm() {
    if (!csv) return;
    setBusy(true);
    const skip: Record<string, string[]> = {};
    for (const id of rejected) {
      const [playerSlug, key] = id.split("|");
      (skip[playerSlug] ??= []).push(key);
    }
    let result: Awaited<ReturnType<typeof importPlayers>>;
    try {
      result = await importPlayers(orgId, csv, sameAs, skip);
    } catch {
      return keepForReload();
    }
    setBusy(false);
    if (result.error) return setError(result.error);
    // Back to Players, which shows how many were added and updated
    router.push(`/${slug}/admin/players?added=${result.added ?? 0}&updated=${approvedPlayers}`);
  }

  /** Answer a "same person?" question; the preview is recalculated with it. */
  async function answer(line: number, slugOrNew: string) {
    if (!csv) return;
    const next = { ...sameAs, [line]: slugOrNew };
    setSameAs(next);
    let updated: ImportPreview;
    try {
      updated = await previewImport(orgId, csv, next);
    } catch {
      return keepForReload();
    }
    // Keep already-answered questions on screen so answers can be changed
    setPreview((prev) => (prev ? { ...updated, duplicates: prev.duplicates } : updated));
  }

  function toggle(id: string) {
    setRejected((r) => {
      const next = new Set(r);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  /** Existing players with at least one change still ticked */
  const approvedPlayers = preview?.changed.filter((p) => p.changes.some((c) => !rejected.has(`${p.slug}|${c.key}`))).length ?? 0;

  const nothing = preview && !preview.added.length && !approvedPlayers;
  const unanswered = preview?.duplicates.filter((d) => !(d.line in sameAs)).length ?? 0;

  return (
    <div className="space-y-6">
      {stale && <ReloadNotice />}
      <section className={card}>
        <p className="text-sm text-neutral-500">
          One row per player, with a header row: first name, last name, email, phone and any of your organization&apos;s extra fields. Rows
          with a slug (from Export players) update that player; rows without one are added as new players. Blank cells leave existing info
          unchanged, and you&apos;ll see every change, including phone and email changes, before anything is saved.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700">
            {busy && !preview ? "Reading…" : "Choose file"}
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <button type="button" onClick={() => setPasting((p) => !p)} aria-expanded={pasting} className={button}>
            Paste
          </button>
          <a
            href={`/${slug}/admin/players/csv?file=example`}
            className="rounded-lg px-3 py-2 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950"
          >
            Download example CSV
          </a>
        </div>
        {pasting && (
          <div className="space-y-2">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={8}
              autoFocus
              spellCheck={false}
              aria-label="Paste CSV or spreadsheet cells"
              placeholder={
                "first name,last name,email\nAlex,Rivera,alex@example.com\n\nOr copy cells (with the header row) straight from Excel or Google Sheets."
              }
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 font-mono text-sm dark:border-neutral-700 dark:bg-neutral-900"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={!pasted.trim() || busy}
                onClick={() => load(pasted, "Pasted text")}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy && !preview ? "Reading…" : "Preview import"}
              </button>
            </div>
          </div>
        )}
        {busy && !preview && <p className="text-sm text-neutral-500">Reading…</p>}
      </section>

      {preview && (
        <div className={`${card} text-sm`}>
          <h2 className="text-lg font-semibold">{fileName}</h2>
          {preview.errors.length > 0 && (
            <div className="space-y-1">
              <p className="font-medium text-red-600 dark:text-red-400">Fix these in the file, then choose it again:</p>
              <ul className="list-disc space-y-0.5 pl-5 text-red-600 dark:text-red-400">
                {preview.errors.slice(0, 20).map((e) => (
                  <li key={e}>{e}</li>
                ))}
                {preview.errors.length > 20 && <li>…and {preview.errors.length - 20} more</li>}
              </ul>
            </div>
          )}
          {preview.warnings.map((w) => (
            <p key={w} className="text-amber-600 dark:text-amber-400">
              {w}
            </p>
          ))}
          {!preview.errors.length && (
            <>
              {preview.duplicates.length > 0 && (
                <div className="space-y-3 rounded-lg bg-amber-50 p-3 dark:bg-amber-950/40">
                  <p className="font-medium">Are these new people?</p>
                  {preview.duplicates.map((d) => (
                    <fieldset key={d.line} className="space-y-1">
                      <legend className="text-neutral-700 dark:text-neutral-300">
                        Line {d.line}: <span className="font-semibold">{d.name}</span>. You already have{" "}
                        {d.matches.map((m) => m.name).join(" and ")}.
                      </legend>
                      {d.matches.map((m) => (
                        <div key={m.slug} className="space-y-1">
                          <label className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`line-${d.line}`}
                              checked={sameAs[d.line] === m.slug}
                              onChange={() => answer(d.line, m.slug)}
                              className="accent-emerald-600"
                            />
                            {sameName(m.name, d.name) ? (
                              <span>
                                Same person as {m.name}
                                {isContactMatch(m.reason) && <span className="text-neutral-500"> ({m.reason})</span>}
                              </span>
                            ) : (
                              <span>
                                Same person, keep &ldquo;{m.name}&rdquo; <span className="text-neutral-500">({m.reason})</span>
                              </span>
                            )}
                          </label>
                          {!sameName(m.name, d.name) && (
                            <label className="flex items-center gap-2">
                              <input
                                type="radio"
                                name={`line-${d.line}`}
                                checked={sameAs[d.line] === `rename:${m.slug}`}
                                onChange={() => answer(d.line, `rename:${m.slug}`)}
                                className="accent-emerald-600"
                              />
                              <span>
                                Same person, rename {m.name} to &ldquo;{d.name}
                                &rdquo;
                              </span>
                            </label>
                          )}
                        </div>
                      ))}
                      {/* Same email or phone: it's someone already in the organization (they can't share them) */}
                      {!d.matches.some((m) => isContactMatch(m.reason)) && (
                        <label className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`line-${d.line}`}
                            checked={sameAs[d.line] === ""}
                            onChange={() => answer(d.line, "")}
                            className="accent-emerald-600"
                          />
                          New player
                        </label>
                      )}
                    </fieldset>
                  ))}
                </div>
              )}
              <Summary label="New players" names={preview.added} />
              {preview.changed.length > 0 && (
                <div className="space-y-2">
                  <p>
                    Changes to existing players: <span className="font-semibold">{preview.changed.length}</span>
                  </p>
                  <ul className="space-y-2">
                    {preview.changed.map((p) => (
                      <li key={p.slug} className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-800">
                        <p className="font-medium">{p.name}</p>
                        <ChangeRows player={p} rejected={rejected} onToggle={toggle} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.unchanged > 0 && (
                <p className="text-neutral-500">
                  {preview.unchanged} existing player
                  {preview.unchanged === 1 ? "" : "s"} in the file with nothing different.
                </p>
              )}
              {nothing && <p className="text-neutral-500">Nothing to import.</p>}
            </>
          )}
          {error && <p className="text-red-600 dark:text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={reset}
              className="rounded-lg px-4 py-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            {!preview.errors.length && !nothing && (
              <button
                type="button"
                onClick={confirm}
                disabled={busy || unanswered > 0}
                title={unanswered ? "Answer the questions above first" : undefined}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy
                  ? "Importing…"
                  : unanswered
                    ? `${unanswered} to answer`
                    : [preview.added.length && `add ${preview.added.length}`, preview.changed.length && `update ${preview.changed.length}`]
                        .filter(Boolean)
                        .join(", ")
                        .replace(/^./, (c) => c.toUpperCase())}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Names that only differ in capitalization or spacing count as the same. */
function sameName(a: string, b: string): boolean {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  return norm(a) === norm(b);
}

function Summary({ label, names }: { label: string; names: string[] }) {
  if (!names.length) return null;
  return (
    <details>
      <summary className="cursor-pointer">
        {label}: <span className="font-semibold">{names.length}</span>
      </summary>
      <p className="mt-1 text-neutral-500">{names.join(", ")}</p>
    </details>
  );
}
