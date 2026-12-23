"use client";

import { arrayMove } from "@dnd-kit/sortable";
import { useState } from "react";
import { inputClass } from "@/components/autosave";
import { SortableItem, SortableList } from "@/components/sortable";
import { tileClass } from "@/lib/sponsor-tile";
import { PHOTO_BUCKET } from "@/lib/photos";
import { decodeImage, resizeLogo } from "@/lib/resize-image";
import { contentBox, tileFor, type SponsorTile } from "@/lib/sponsor-tile";
import type { Sponsor } from "@/lib/sponsors";
import { createClient } from "@/lib/supabase/client";
import { usePasteImages } from "@/lib/use-paste-images";
import { addSponsor, createImageUpload, deleteSponsor, reorderSponsors, updateSponsor } from "./actions";
import type { BrandLevel } from "./level";

/** Cuts blank margins off a logo (transparent or a solid box) so it fills its tile. */
async function trimLogo(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return blob;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const box = contentBox(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  if (!box) return blob;
  const out = document.createElement("canvas");
  out.width = box.w;
  out.height = box.h;
  out.getContext("2d")!.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return new Promise((resolve) => out.toBlob((b) => resolve(b ?? blob), "image/png"));
}

/** Looks at a logo's colors to pick the tile it shows on (see tileFor). */
async function suggestTile(blob: Blob): Promise<SponsorTile> {
  const bitmap = await createImageBitmap(blob);
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "light";
  ctx.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  return tileFor(ctx.getImageData(0, 0, size, size).data);
}

/** A logo on its tile, on a light page and a dark page, so admins can check both themes. */
function BothThemes({ src, tile, name }: { src: string; tile: SponsorTile; name: string }) {
  return (
    <div className="flex shrink-0 gap-1.5" title="How it looks in light and dark mode">
      {(["bg-neutral-100", "bg-neutral-950"] as const).map((page) => (
        <div key={page} className={`rounded-lg p-1.5 ${page}`}>
          <div className={`flex h-12 w-24 items-center justify-center rounded-md border p-1.5 ${tileClass(tile)}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- storage or local preview URL */}
            <img src={src} alt={name} className="h-full w-full object-contain" />
          </div>
        </div>
      ))}
    </div>
  );
}

function TilePicker({ value, onChange, disabled }: { value: SponsorTile; onChange: (t: SponsorTile) => void; disabled?: boolean }) {
  return (
    <div
      role="radiogroup"
      aria-label="Background"
      className="inline-flex rounded-lg border border-neutral-300 p-0.5 text-xs dark:border-neutral-700"
    >
      {(["light", "dark"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={value === t}
          disabled={disabled}
          onClick={() => onChange(t)}
          className={`rounded-md px-2 py-1 ${value === t ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900" : "text-neutral-600 dark:text-neutral-300"}`}
        >
          {t === "light" ? "Light background" : "Dark background"}
        </button>
      ))}
    </div>
  );
}

/**
 * One list of sponsors (an organization's, a league's or a season's own): logo, name,
 * optional link, the tile behind the logo, and their order.
 */
export function SponsorsEditor({ level, id: owner, initial }: { level: BrandLevel; id: string; initial: Sponsor[] }) {
  const [list, setList] = useState(initial);
  const [draft, setDraft] = useState<{ blob: Blob; preview: string; tile: SponsorTile; name: string; link: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  async function pick(file: File) {
    setError(null);
    try {
      await decodeImage(file).then((b) => b.close()); // clear message for files that aren't images
      const blob = await trimLogo(await resizeLogo(file));
      const tile = await suggestTile(blob);
      if (draft) URL.revokeObjectURL(draft.preview);
      setDraft({ blob, preview: URL.createObjectURL(blob), tile, name: "", link: "" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that image.");
    }
  }
  usePasteImages((files) => pick(files[0]), !busy);

  async function add() {
    if (!draft) return;
    if (!draft.name.trim()) return setError("Give the sponsor a name.");
    setBusy(true);
    setError(null);
    try {
      const ticket = await createImageUpload(level, owner, "sponsor");
      if ("error" in ticket) throw new Error(ticket.error);
      const { error: uploadError } = await createClient()
        .storage.from(PHOTO_BUCKET)
        .uploadToSignedUrl(ticket.path, ticket.token, draft.blob, { contentType: "image/png" });
      if (uploadError) throw new Error("Upload failed.");
      const result = await addSponsor(level, owner, { name: draft.name, link: draft.link, tile: draft.tile, path: ticket.path });
      if (result.error || !result.sponsor) throw new Error(result.error ?? "Couldn't add the sponsor.");
      const s = result.sponsor;
      setList((l) => [...l, { id: s.id, name: s.name, url: s.link_url, logoUrl: draft.preview, tile: s.tile }]);
      setDraft(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't add the sponsor.");
    }
    setBusy(false);
  }

  async function save(id: string, patch: Partial<Sponsor>) {
    const before = list.find((s) => s.id === id)!;
    const next = { ...before, ...patch };
    setList((l) => l.map((s) => (s.id === id ? next : s)));
    const result = await updateSponsor(level, owner, id, { name: next.name, link: next.url ?? "", tile: next.tile });
    setRowError((e) => ({ ...e, [id]: result.error ?? "" }));
    if (result.error) setList((l) => l.map((s) => (s.id === id ? before : s)));
  }

  const ids = list.map((s) => s.id);
  async function reorder(order: string[]) {
    setList((l) => order.flatMap((id) => l.find((s) => s.id === id) ?? []));
    const result = await reorderSponsors(level, owner, order);
    if (result.error) setError(result.error);
  }

  async function remove(s: Sponsor) {
    if (!confirm(`Remove ${s.name}?`)) return;
    const result = await deleteSponsor(level, owner, s.id);
    if (result.error) return setRowError((e) => ({ ...e, [s.id]: result.error! }));
    setList((l) => l.filter((x) => x.id !== s.id));
  }

  return (
    <div className="space-y-4">
      {list.length > 0 && (
        <SortableList ids={ids} onReorder={reorder}>
          <ul className="space-y-3">
            {list.map((s, i) => (
              <SortableItem
                key={s.id}
                id={s.id}
                label={s.name}
                byGrip
                className="space-y-2 rounded-xl border border-neutral-200 p-3 dark:border-neutral-800"
              >
                {(grip) => (
                  <>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                      <BothThemes src={s.logoUrl} tile={s.tile} name={s.name} />
                      <div className="w-full min-w-0 flex-1 space-y-2">
                        <input
                          defaultValue={s.name}
                          onBlur={(e) => e.target.value.trim() !== s.name && save(s.id, { name: e.target.value.trim() })}
                          aria-label="Sponsor name"
                          placeholder="Sponsor name"
                          className={`${inputClass} w-full`}
                        />
                        <input
                          defaultValue={s.url ?? ""}
                          onBlur={(e) => e.target.value.trim() !== (s.url ?? "") && save(s.id, { url: e.target.value.trim() || null })}
                          aria-label="Sponsor link"
                          placeholder="Link (optional)"
                          inputMode="url"
                          autoCapitalize="none"
                          className={`${inputClass} w-full`}
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <TilePicker value={s.tile} onChange={(tile) => save(s.id, { tile })} />
                      <div className="flex items-center gap-1">
                        {grip}
                        <button
                          type="button"
                          onClick={() => reorder(arrayMove(ids, i, i - 1))}
                          disabled={i === 0}
                          aria-label={`Move ${s.name} up`}
                          className="rounded-md px-2 py-1 text-sm hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => reorder(arrayMove(ids, i, i + 1))}
                          disabled={i === list.length - 1}
                          aria-label={`Move ${s.name} down`}
                          className="rounded-md px-2 py-1 text-sm hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(s)}
                          className="rounded-md px-2 py-1 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    {rowError[s.id] && <p className="text-xs text-red-600 dark:text-red-400">{rowError[s.id]}</p>}
                  </>
                )}
              </SortableItem>
            ))}
          </ul>
        </SortableList>
      )}

      {draft ? (
        <div className="space-y-2 rounded-xl border border-emerald-300 p-3 dark:border-emerald-800">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
            <BothThemes src={draft.preview} tile={draft.tile} name={draft.name || "New sponsor"} />
            <div className="w-full min-w-0 flex-1 space-y-2">
              <input
                autoFocus
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                aria-label="Sponsor name"
                placeholder="Sponsor name"
                className={`${inputClass} w-full`}
              />
              <input
                value={draft.link}
                onChange={(e) => setDraft({ ...draft, link: e.target.value })}
                aria-label="Sponsor link"
                placeholder="Link (optional)"
                inputMode="url"
                autoCapitalize="none"
                className={`${inputClass} w-full`}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TilePicker value={draft.tile} onChange={(tile) => setDraft({ ...draft, tile })} disabled={busy} />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={busy}
                className="rounded-lg px-3 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={add}
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? "Adding…" : "Add sponsor"}
              </button>
            </div>
          </div>
          <p className="text-xs text-neutral-500">
            We picked the background so the logo shows in light and dark mode. Switch it if it looks off.
          </p>
        </div>
      ) : (
        <label className="inline-block cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800">
          + Add sponsor
          <input
            type="file"
            accept="image/*,.heic,.heif"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) pick(f);
            }}
          />
        </label>
      )}
      {!draft && (
        <p className="text-xs text-neutral-500">Upload a logo (a PNG with a clear background looks best). Tapping a logo opens its link.</p>
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
