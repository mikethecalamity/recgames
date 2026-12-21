"use client";

import { createPhotoUpload, setPlayerPhoto } from "@/app/[org]/admin/players/actions";
import { PHOTO_BUCKET } from "@/lib/photos";
import { cropToJpeg, type Crop } from "@/lib/resize-image";
import { createClient } from "@/lib/supabase/client";

/** The server couldn't be reached (usually RecGames was updated while the page was open). */
export class ServerUnreachable extends Error {}

const SOURCE_MAX = 1600;

/** The original, shrunk to at most 1600 px, as JPEG; `scale` converts crop coordinates. */
async function sourceJpeg(bitmap: ImageBitmap): Promise<{ blob: Blob; scale: number }> {
  const scale = Math.min(1, SOURCE_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't process that image");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't process that image"))), "image/jpeg", 0.9),
  );
  return { blob, scale };
}

/**
 * Saves a player's photo: the circle cut from `bitmap` at `crop`, plus the original so
 * it can be re-cropped later. With `keepSource`, `bitmap` is the original already on
 * file and only a new circle is uploaded.
 */
export async function uploadPlayerPhoto(orgId: string, playerId: string, bitmap: ImageBitmap, crop: Crop, keepSource = false) {
  const photo = await cropToJpeg(bitmap, crop);
  const ticket = await createPhotoUpload(orgId, playerId).catch(() => {
    throw new ServerUnreachable();
  });
  if ("error" in ticket) throw new Error(ticket.error);
  const storage = createClient().storage.from(PHOTO_BUCKET);
  const { error } = await storage.uploadToSignedUrl(ticket.path, ticket.token, photo, { contentType: "image/jpeg" });
  if (error) throw new Error("Upload failed.");

  let saveCrop = crop;
  if (!keepSource) {
    const source = await sourceJpeg(bitmap);
    const { error: srcError } = await storage.uploadToSignedUrl(
      ticket.path.replace(/\.jpg$/, ".src.jpg"),
      ticket.sourceToken,
      source.blob,
      {
        contentType: "image/jpeg",
      },
    );
    // The photo itself is fine without its original; it just can't be re-cropped as fully
    saveCrop = srcError ? { x: 0, y: 0, size: 0 } : { x: crop.x * source.scale, y: crop.y * source.scale, size: crop.size * source.scale };
  }
  const saved = await setPlayerPhoto(orgId, playerId, ticket.path, saveCrop.size ? saveCrop : null, keepSource).catch(() => {
    throw new ServerUnreachable();
  });
  if (saved.error) throw new Error(saved.error);
}
