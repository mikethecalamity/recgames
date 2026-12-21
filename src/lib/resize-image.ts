"use client";

/** Square area of the source image to keep, in source pixels. */
export interface Crop {
  x: number;
  y: number;
  size: number;
}

/** The biggest centered square. */
export function centerCrop(width: number, height: number): Crop {
  const size = Math.min(width, height);
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

/** Nearly square pictures don't need positioning. */
export function isSquarish(width: number, height: number): boolean {
  return Math.abs(width - height) / Math.max(width, height) < 0.03;
}

/** Cuts the crop out of the image, at most `size` px, as JPEG (phone photos go from MB to ~50 KB). */
export function cropToJpeg(bitmap: ImageBitmap, crop: Crop, size = 512): Promise<Blob> {
  const out = Math.round(Math.min(size, crop.size));
  const canvas = document.createElement("canvas");
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't process that image");
  ctx.drawImage(bitmap, crop.x, crop.y, crop.size, crop.size, 0, 0, out, out);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't process that image"))), "image/jpeg", 0.85),
  );
}

/** Shrinks a photo in the browser before upload, square-cropped to the center. */
export async function resizeImage(file: File, size = 512): Promise<Blob> {
  const bitmap = await decodeImage(file);
  try {
    return await cropToJpeg(bitmap, centerCrop(bitmap.width, bitmap.height), size);
  } finally {
    bitmap.close();
  }
}

/** Shrinks a logo to fit within `max` px, keeping its shape and transparency (PNG). */
export async function resizeLogo(file: File, max = 800): Promise<Blob> {
  const bitmap = await decodeImage(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't process that image");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't process that image"))), "image/png"),
  );
}

const HEIC = /\.(heic|heif)$/i;

/**
 * Opens the image. iPhone HEIC photos only open natively in Safari, so elsewhere
 * they're converted in the browser (the converter is only downloaded when needed).
 */
export async function decodeImage(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch (e) {
    const { heicTo, isHeic } = await import("heic-to/next");
    if (!HEIC.test(file.name) && !/hei[cf]/i.test(file.type) && !(await isHeic(file))) throw e;
    return heicTo({ blob: file, type: "bitmap" });
  }
}
