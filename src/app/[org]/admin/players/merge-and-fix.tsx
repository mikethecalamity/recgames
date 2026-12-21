"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { dismissDuplicate, mergePlayers } from "./actions";

type Side = { id: string; slug: string; name: string; email: string; seasons: number };
export type MergePair = { a: Side; b: Side; reason: string };

/** "Merge & fix": likely duplicate players, with a red count, to merge or mark as different people. */
export function MergeAndFix({ slug, orgId, pairs }: { slug: string; orgId: string; pairs: MergePair[] }) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const router = useRouter();

  const key = (p: MergePair) => `${p.a.id}:${p.b.id}`;
  // A merged player can't be in another pair any more
  const gone = new Set(pairs.filter((p) => hidden.has(key(p))).flatMap((p) => [p.a.id, p.b.id]));
  const shown = pairs.filter((p) => !hidden.has(key(p)) && !(gone.has(p.a.id) && gone.has(p.b.id)));
  const count = shown.length;

  function act(p: MergePair, fn: () => Promise<{ error?: string }>, refresh: boolean) {
    setBusy(key(p));
    setError(null);
    start(async () => {
      const r = await fn();
      setBusy(null);
      if (r.error) return setError({ key: key(p), message: r.error });
      setHidden((h) => new Set(h).add(key(p)));
      if (refresh) router.refresh();
    });
  }

  const merge = (p: MergePair, keep: Side, dupe: Side) =>
    confirm(
      `Merge ${dupe.name} into ${keep.name}?\n\nAll of ${dupe.name}'s seasons move to ${keep.name}, blank info is filled in from ${dupe.name}, and ${dupe.name} is deleted. This can't be undone.`,
    ) && act(p, () => mergePlayers(orgId, keep.id, dupe.slug), true);

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        // Nothing to fix: grey and not clickable (still closable if it's open after fixing the last one)
        disabled={count === 0 && !open}
        title={count === 0 ? "No possible duplicates right now" : undefined}
        className="relative inline-flex items-center gap-2 rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:text-neutral-400 disabled:hover:bg-transparent dark:border-neutral-700 dark:hover:bg-neutral-800 dark:disabled:border-neutral-800 dark:disabled:text-neutral-600"
      >
        Merge &amp; fix
        {count > 0 && (
          <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white">
            {count}
          </span>
        )}
      </button>

      {open && (
        <div className="space-y-2">
          {count === 0 ? (
            <p className="text-sm text-neutral-500">No possible duplicates. Everyone looks like a different person.</p>
          ) : (
            <p className="text-sm text-neutral-500">These might be the same person. Merge them, or mark them as different people.</p>
          )}
          {shown.map((p) => (
            <div key={key(p)} className="space-y-2 rounded-lg border border-neutral-200 p-3 text-sm dark:border-neutral-800">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Person slug={slug} side={p.a} />
                <span className="text-neutral-400">&amp;</span>
                <Person slug={slug} side={p.b} />
                <span className="text-xs text-neutral-500">({p.reason})</span>
              </div>
              {busy === key(p) ? (
                <p className="text-neutral-500">Saving…</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => merge(p, p.a, p.b)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
                  >
                    Keep {p.a.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => merge(p, p.b, p.a)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
                  >
                    Keep {p.b.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => act(p, () => dismissDuplicate(orgId, p.a.id, p.b.id), false)}
                    className="rounded-lg px-3 py-1.5 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    Not the same
                  </button>
                </div>
              )}
              {error?.key === key(p) && <p className="text-red-600 dark:text-red-400">{error.message}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Person({ slug, side }: { slug: string; side: Side }) {
  return (
    <span>
      <Link href={`/${slug}/admin/players/${side.slug}`} className="font-semibold hover:underline">
        {side.name}
      </Link>{" "}
      <span className="text-xs text-neutral-500">
        {[side.email, `${side.seasons} season${side.seasons === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}
