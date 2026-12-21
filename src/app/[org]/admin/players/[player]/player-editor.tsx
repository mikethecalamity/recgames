"use client";

import { ZoomablePhoto } from "@/components/photo-zoom";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input, Select } from "@/components/ui";
import { initials, photoUrl, sourcePath } from "@/lib/photos";
import { ServerUnreachable, uploadPlayerPhoto } from "@/lib/player-photo-upload";
import { PhotoCropper } from "@/components/photo-cropper";
import { centerCrop, decodeImage, isSquarish, type Crop } from "@/lib/resize-image";
import { usePasteImages } from "@/lib/use-paste-images";
import { fieldValuesOf, type CustomField, type PlayerWithContact } from "@/lib/types";
import { setPlayerPhoto, updatePlayer } from "../actions";

/** Player details with a pencil that switches to an edit form. */
export function PlayerEditor({
  orgId,
  player,
  fields,
  children,
}: {
  orgId: string;
  player: PlayerWithContact;
  fields: CustomField[];
  /** Read-only details shown when not editing. */
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-4">
        <PlayerPhoto orgId={orgId} player={player} editable={editing} />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">
            {player.first_name} {player.last_name}
          </h1>
          <p className="text-sm text-neutral-500">{player.slug}</p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label="Edit player"
            title="Edit player"
            className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 hover:text-emerald-700 dark:hover:bg-neutral-800"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.9 4.1a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4L16.9 4.1Z" />
            </svg>
          </button>
        )}
      </div>

      {editing ? (
        <ActionForm action={updatePlayer.bind(null, orgId, player.id)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <Input name="first_name" defaultValue={player.first_name} required autoFocus />
            </Field>
            <Field label="Last name">
              <Input name="last_name" defaultValue={player.last_name} />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" defaultValue={player.player_contacts?.email ?? ""} />
            </Field>
            <Field label="Phone">
              <Input name="phone" type="tel" defaultValue={player.player_contacts?.phone ?? ""} />
            </Field>
            {fields.map((f) => (
              <Field key={f.id} label={f.name}>
                {f.type === "choice" ? (
                  <Select name={`field:${f.id}`} defaultValue={String(fieldValuesOf(player)[f.id] ?? "")}>
                    <option value="">—</option>
                    {f.options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    name={`field:${f.id}`}
                    type={f.type === "number" ? "number" : "text"}
                    step="any"
                    defaultValue={String(fieldValuesOf(player)[f.id] ?? "")}
                  />
                )}
              </Field>
            ))}
          </div>
          <Field label="Slug" hint="Used to match this player in CSV imports.">
            <Input name="slug" defaultValue={player.slug} pattern="[a-z0-9]+(-[a-z0-9]+)*" required className="font-mono" />
          </Field>
          <div className="flex justify-end gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-lg px-4 py-2 text-sm text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <SubmitButton>Save</SubmitButton>
          </div>
        </ActionForm>
      ) : (
        children
      )}
    </div>
  );
}

function PlayerPhoto({ orgId, player, editable }: { orgId: string; player: PlayerWithContact; editable: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = photoUrl(player.photo_path);

  // Non-square photos are positioned in the circle first; ✎ re-positions a saved one
  const [cropping, setCropping] = useState<{ bitmap: ImageBitmap; initial?: Crop; keepSource: boolean } | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const bitmap = await decodeImage(file);
      if (isSquarish(bitmap.width, bitmap.height)) await save(bitmap, centerCrop(bitmap.width, bitmap.height), false);
      else setCropping({ bitmap, keepSource: false });
    } catch {
      setError("Couldn't read that image. Try a JPEG or PNG.");
    }
  }

  /** ✎: open the original the photo was cut from (or the photo itself for older ones). */
  async function recrop() {
    if (!player.photo_path || !url) return;
    setError(null);
    setBusy(true);
    try {
      const original = await fetch(photoUrl(sourcePath(player.photo_path))!, { cache: "no-store" });
      if (!original.ok) throw new Error("no original");
      setCropping({ bitmap: await createImageBitmap(await original.blob()), initial: player.photo_crop ?? undefined, keepSource: true });
    } catch {
      try {
        const current = await fetch(url, { cache: "no-store" });
        setCropping({ bitmap: await createImageBitmap(await current.blob()), keepSource: false });
      } catch {
        setError("Couldn't open this photo.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function save(bitmap: ImageBitmap, crop: Crop, keepSource: boolean) {
    setCropping(null);
    setBusy(true);
    setError(null);
    try {
      await uploadPlayerPhoto(orgId, player.id, bitmap, crop, keepSource);
      router.refresh();
    } catch (e) {
      setError(
        e instanceof ServerUnreachable
          ? "RecGames was just updated. Reload the page and try again."
          : e instanceof Error
            ? e.message
            : "Upload failed.",
      );
    } finally {
      bitmap.close();
      setBusy(false);
    }
  }

  usePasteImages((files) => upload(files[0]), editable && !busy && !cropping);

  async function removePhoto() {
    setBusy(true);
    const result = await setPlayerPhoto(orgId, player.id, null);
    setBusy(false);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  return (
    <div className="shrink-0 space-y-1 text-center">
      {cropping && (
        <PhotoCropper
          bitmap={cropping.bitmap}
          initial={cropping.initial}
          onSave={(crop) => save(cropping.bitmap, crop, cropping.keepSource)}
          onCancel={() => {
            cropping.bitmap.close();
            setCropping(null);
          }}
        />
      )}
      {url ? (
        <span className="relative block">
          <ZoomablePhoto
            src={url}
            alt={`${player.first_name} ${player.last_name}`.trim()}
            className={`block h-20 w-20 rounded-full object-cover ${busy ? "opacity-50" : ""}`}
          />
          {editable && !busy && (
            <button
              type="button"
              onClick={recrop}
              title="Edit: move the circle"
              aria-label="Edit the photo's position"
              className="absolute -bottom-1 -left-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white ring-2 ring-white hover:bg-black dark:ring-neutral-950"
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
        </span>
      ) : (
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-neutral-200 text-2xl font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
          {initials(player.first_name, player.last_name)}
        </span>
      )}
      {editable && (
        <div className="flex flex-col text-xs">
          <label className="cursor-pointer text-emerald-700 hover:underline dark:text-emerald-400">
            {busy ? "Uploading…" : url ? "Change" : "Add photo"}
            <input
              type="file"
              accept="image/*,.heic,.heif"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {url && !busy && (
            <button type="button" onClick={removePhoto} className="text-neutral-500 hover:text-red-600">
              Remove
            </button>
          )}
        </div>
      )}
      {error && <p className="max-w-20 text-xs text-red-600">{error}</p>}
    </div>
  );
}
