"use client";

import { unzipSync } from "fflate";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { guessPlayer } from "@/lib/photo-names";
import { usePasteImages } from "@/lib/use-paste-images";
import { photoUrl } from "@/lib/photos";
import { PhotoCropper } from "@/components/photo-cropper";
import { centerCrop, cropToJpeg, decodeImage, type Crop } from "@/lib/resize-image";
import { ServerUnreachable, uploadPlayerPhoto } from "@/lib/player-photo-upload";
import { uid } from "@/lib/uid";
import { ReloadNotice } from "@/components/reload-notice";
import { RELOADING } from "@/components/update-watcher";
import { storeFiles, takeFiles } from "@/lib/tab-store";

type PlayerOption = {
  id: string;
  slug: string;
  first_name: string;
  last_name: string;
  photo_path: string | null;
};
type Item = {
  key: string;
  file: string;
  url?: string;
  blob?: Blob;
  /** Original file and the square kept from it (the ✎ button changes it) */
  source?: File;
  crop?: Crop;
  playerId: string;
  guessed: boolean;
  state: "ready" | "saving" | "saved" | "error";
  error?: string;
};

const IMAGE = /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i;
const name = (p: PlayerOption) => `${p.first_name} ${p.last_name}`.trim();

/** Bulk photo import: files or a zip → a grid where each photo is assigned to a player. */
export function BulkPhotos({ orgId, players }: { orgId: string; players: PlayerOption[] }) {
  const [items, setItems] = useState<Item[]>([]);
  const [reading, setReading] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const urls = useRef<string[]>([]);
  const router = useRouter();

  // Free thumbnail memory when leaving the page
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // If RecGames is updated while photos are waiting, keep them through the reload
  const [stale, setStale] = useState(false);
  const draftKey = `bulk-photos:${orgId}`;
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  });
  const keep = () =>
    storeFiles(
      draftKey,
      latest.current
        .filter((i) => i.state !== "saved" && i.blob)
        .map((i) => ({ ...i, url: undefined, state: "ready" as const, error: undefined })),
    );
  useEffect(() => {
    const save = () => void keep();
    window.addEventListener(RELOADING, save);
    // Back after a reload: put the waiting photos back
    takeFiles<Item[]>(draftKey).then((saved) => {
      if (!saved?.length) return;
      const restored = saved.map((i) => {
        const url = URL.createObjectURL(i.blob!);
        urls.current.push(url);
        return { ...i, url };
      });
      setItems((it) => [...restored, ...it]);
    });
    return () => window.removeEventListener(RELOADING, save);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addFiles(list: FileList | File[]) {
    const files: File[] = [];
    for (const f of Array.from(list)) {
      if (/\.zip$/i.test(f.name)) {
        setReading(`Opening ${f.name}…`);
        try {
          const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), {
            filter: (e) => IMAGE.test(e.name) && !e.name.startsWith("__MACOSX/") && !/(^|\/)\./.test(e.name),
          });
          for (const [path, data] of Object.entries(entries)) files.push(new File([data], path.split("/").pop()!));
        } catch {
          setItems((it) => [
            ...it,
            {
              key: uid(),
              file: f.name,
              playerId: "",
              guessed: false,
              state: "error",
              error: "Couldn't open this zip.",
            },
          ]);
        }
      } else if (f.type.startsWith("image/") || IMAGE.test(f.name)) {
        files.push(f);
      }
    }
    // Shrink one at a time so big batches don't freeze the phone
    const taken = new Set(items.map((i) => i.playerId).filter(Boolean));
    for (const [i, f] of files.entries()) {
      setReading(`Preparing photo ${i + 1} of ${files.length}…`);
      const guess = guessPlayer(f.name, players);
      const playerId = guess && !taken.has(guess.id) ? guess.id : "";
      if (playerId) taken.add(playerId);
      try {
        const bitmap = await decodeImage(f);
        const crop = centerCrop(bitmap.width, bitmap.height);
        const blob = await cropToJpeg(bitmap, crop).finally(() => bitmap.close());
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        setItems((it) => [
          ...it,
          {
            key: uid(),
            file: f.name,
            url,
            blob,
            source: f,
            crop,
            playerId,
            guessed: !!playerId,
            state: "ready",
          },
        ]);
      } catch {
        setItems((it) => [
          ...it,
          {
            key: uid(),
            file: f.name,
            playerId: "",
            guessed: false,
            state: "error",
            error: "Couldn't read this image. Try a JPEG or PNG.",
          },
        ]);
      }
    }
    setReading(null);
  }

  // Edit (✎): reposition the circle on the original photo
  const [adjusting, setAdjusting] = useState<{ key: string; bitmap: ImageBitmap; crop?: Crop } | null>(null);
  async function startAdjust(item: Item) {
    if (!item.source) return;
    try {
      setAdjusting({ key: item.key, bitmap: await decodeImage(item.source), crop: item.crop });
    } catch {
      patch(item.key, { error: "Couldn't open this photo again." });
    }
  }
  async function finishAdjust(crop: Crop) {
    if (!adjusting) return;
    const { key, bitmap } = adjusting;
    setAdjusting(null);
    const blob = await cropToJpeg(bitmap, crop).finally(() => bitmap.close());
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    patch(key, { blob, url, crop, state: "ready", error: undefined });
  }

  // Pasting a copied picture (or files copied in Explorer/Finder)
  usePasteImages(addFiles, !reading && !saving && !adjusting);

  const patch = (key: string, p: Partial<Item>) => setItems((it) => it.map((x) => (x.key === key ? { ...x, ...p } : x)));

  // A player picked for two photos
  const doubled = useMemo(() => {
    const seen = new Map<string, number>();
    for (const i of items) if (i.playerId && i.state !== "saved") seen.set(i.playerId, (seen.get(i.playerId) ?? 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([id]) => id));
  }, [items]);
  const toSave = items.filter((i) => i.playerId && !i.guessed && i.blob && (i.state === "ready" || i.state === "error"));
  const unconfirmed = items.filter((i) => i.guessed && i.playerId && i.state !== "saved");
  // Every photo must have a confirmed player (or be removed) before saving
  const unassigned = items.filter((i) => i.state !== "saved" && (!i.blob || !i.playerId)).length;
  const blockedReason = unassigned
    ? `Pick a player for ${unassigned} photo${unassigned === 1 ? "" : "s"}, or remove ${unassigned === 1 ? "it" : "them"} with ✕`
    : unconfirmed.length
      ? "Confirm the matched players first"
      : doubled.size
        ? "Each player can only get one photo"
        : undefined;
  const savedCount = items.filter((i) => i.state === "saved").length;

  async function saveAll() {
    setSaving(true);
    for (const item of toSave) {
      patch(item.key, { state: "saving", error: undefined });
      try {
        const bitmap = await decodeImage(item.source!);
        try {
          await uploadPlayerPhoto(orgId, item.playerId, bitmap, item.crop ?? centerCrop(bitmap.width, bitmap.height));
        } finally {
          bitmap.close();
        }
        patch(item.key, { state: "saved" });
      } catch (e) {
        if (e instanceof ServerUnreachable) {
          // RecGames was updated (or the connection dropped): this page can't save any more.
          // Keep the photos for after a reload instead of failing every one.
          patch(item.key, { state: "ready" });
          await keep();
          setStale(true);
          break;
        }
        patch(item.key, { state: "error", error: e instanceof Error ? e.message : "Upload failed." });
      }
    }
    setSaving(false);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {stale && (
        <ReloadNotice message="RecGames was just updated (or the connection dropped) while this page was open. Reload to finish; the photos that weren't saved yet will be waiting." />
      )}
      {adjusting && (
        <PhotoCropper
          bitmap={adjusting.bitmap}
          initial={adjusting.crop}
          onSave={finishAdjust}
          onCancel={() => {
            adjusting.bitmap.close();
            setAdjusting(null);
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700">
          {items.length ? "Add more photos" : "Choose photos or a .zip"}
          <input
            type="file"
            multiple
            accept="image/*,.heic,.heif,.zip,application/zip"
            className="sr-only"
            disabled={!!reading || saving}
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {reading && <span className="text-sm text-neutral-500">{reading}</span>}
      </div>

      {items.length > 0 && (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((item) => {
              const player = players.find((p) => p.id === item.playerId);
              return (
                <li
                  key={item.key}
                  className={`flex gap-3 rounded-xl border p-2 sm:block sm:space-y-2 ${
                    item.state === "saved"
                      ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30"
                      : item.state === "error" || doubled.has(item.playerId)
                        ? "border-red-400"
                        : "border-neutral-200 dark:border-neutral-800"
                  }`}
                >
                  <div className="relative aspect-square w-28 shrink-0 self-start overflow-hidden rounded-lg bg-neutral-100 sm:w-auto dark:bg-neutral-800">
                    {item.url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- local preview
                      <img src={item.url} alt="" className="h-full w-full rounded-full object-cover" />
                    ) : (
                      <span className="flex h-full items-center justify-center p-2 text-center text-xs text-neutral-500">No preview</span>
                    )}
                    {item.state !== "saved" && item.state !== "saving" && (
                      <button
                        type="button"
                        onClick={() => setItems((it) => it.filter((x) => x.key !== item.key))}
                        aria-label={`Remove ${item.file}`}
                        title="Remove"
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-sm text-white hover:bg-red-600"
                      >
                        ✕
                      </button>
                    )}
                    {item.source && item.blob && (item.state === "ready" || item.state === "error") && (
                      <button
                        type="button"
                        onClick={() => startAdjust(item)}
                        disabled={saving}
                        title="Edit: move the circle onto their face"
                        aria-label={`Edit the crop for ${item.file}`}
                        className="absolute bottom-1 left-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="h-4 w-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden
                        >
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                      </button>
                    )}
                    {item.state === "saved" && (
                      <span className="absolute right-1 top-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
                        ✓ Saved
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="truncate text-xs text-neutral-500" title={item.file}>
                      {item.file}
                    </p>
                    {item.blob && (
                      <select
                        value={item.playerId}
                        disabled={item.state === "saved" || item.state === "saving" || saving}
                        onChange={(e) =>
                          patch(item.key, {
                            playerId: e.target.value,
                            guessed: false,
                            state: "ready",
                            error: undefined,
                          })
                        }
                        aria-label={`Player for ${item.file}`}
                        className={`w-full rounded-lg border bg-white px-2 py-1.5 text-sm dark:bg-neutral-900 ${
                          item.playerId && !item.guessed ? "border-neutral-300 dark:border-neutral-700" : "border-amber-400"
                        } ${item.playerId ? "" : "text-neutral-500"}`}
                      >
                        <option value="">Who is this?</option>
                        {players.map((p) => (
                          <option key={p.id} value={p.id}>
                            {name(p)}
                            {p.photo_path ? " (has photo)" : ""}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="min-h-4 text-xs">
                      {item.state === "saving" && <span className="text-neutral-500">Uploading…</span>}
                      {item.error && <span className="text-red-600 dark:text-red-400">{item.error}</span>}
                      {!item.error && doubled.has(item.playerId) && (
                        <span className="text-red-600 dark:text-red-400">Picked for another photo too</span>
                      )}
                      {!item.error && !doubled.has(item.playerId) && item.state === "ready" && player?.photo_path && (
                        <span className="flex items-center gap-1 text-neutral-500">
                          {/* eslint-disable-next-line @next/next/no-img-element -- tiny current photo */}
                          <img src={photoUrl(player.photo_path)!} alt="" className="h-4 w-4 rounded-full object-cover" />
                          Replaces their photo
                        </span>
                      )}
                      {item.guessed && item.playerId && item.state === "ready" && (
                        <span className="mt-1 block space-y-1">
                          <span className="block text-amber-700 dark:text-amber-400">Matched by file name</span>
                          <button
                            type="button"
                            onClick={() => patch(item.key, { guessed: false })}
                            className="w-full rounded-md bg-emerald-600 px-2 py-1 font-medium text-white hover:bg-emerald-700"
                          >
                            Confirm
                          </button>
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-neutral-200 bg-white/90 py-3 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/90">
            {unconfirmed.length > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setItems((it) => it.map((x) => (x.guessed ? { ...x, guessed: false } : x)))}
                className="rounded-lg border border-amber-400 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950"
              >
                {unconfirmed.length === 1 ? "Confirm match" : `Confirm all ${unconfirmed.length} matches`}
              </button>
            )}
            <span className={`text-sm ${blockedReason ? "text-amber-700 dark:text-amber-400" : "text-neutral-500"}`}>
              {savedCount > 0 && `${savedCount} saved · `}
              {blockedReason ?? "Ready to save"}
            </span>
            <button
              type="button"
              onClick={saveAll}
              disabled={saving || !!reading || !toSave.length || !!blockedReason}
              title={blockedReason}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? "Saving…" : `Save ${toSave.length} photo${toSave.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
