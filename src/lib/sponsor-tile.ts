export type SponsorTile = "light" | "dark";

/**
 * Picks the tile behind a sponsor logo from its pixels (RGBA, e.g. a small canvas
 * sample), so it shows in both light and dark themes:
 * - a logo that fills its own background (a JPEG, a logo on a white box): light
 * - a mostly white / very light logo on transparency: dark
 * - anything else (dark or colorful on transparency): light
 */
export function tileFor(pixels: Uint8ClampedArray): SponsorTile {
  let visible = 0;
  let total = 0;
  let light = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    total++;
    const alpha = pixels[i + 3];
    if (alpha < 128) continue;
    visible++;
    // Relative luminance (0–1)
    const lum = (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
    light += lum;
  }
  if (!visible || visible / total > 0.95) return "light";
  return light / visible > 0.7 ? "dark" : "light";
}

/**
 * The part of a logo that isn't blank margin: transparent pixels, or a solid
 * background matching all four corners (e.g. a logo saved on a white box).
 * Returns null when there's nothing to trim.
 */
export function contentBox(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number } | null {
  const at = (x: number, y: number) => (y * width + x) * 4;
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  const near = (i: number, j: number) =>
    Math.abs(pixels[i] - pixels[j]) < 24 && Math.abs(pixels[i + 1] - pixels[j + 1]) < 24 && Math.abs(pixels[i + 2] - pixels[j + 2]) < 24;
  // A solid background: every corner opaque and the same color
  const solid = corners.every((c) => pixels[c + 3] > 240 && near(c, corners[0]));
  const blank = (i: number) => pixels[i + 3] < 16 || (solid && pixels[i + 3] > 240 && near(i, corners[0]));

  let minX = width,
    minY = height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (blank(at(x, y))) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null; // all blank
  // Keep a little breathing room
  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.03);
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  const box = { x, y, w: Math.min(width, maxX + pad + 1) - x, h: Math.min(height, maxY + pad + 1) - y };
  return box.w === width && box.h === height ? null : box;
}

/** The tile behind a logo: the same in both themes, so all-white or all-black logos always show. */
export const tileClass = (tile: SponsorTile) =>
  tile === "dark" ? "border-neutral-700 bg-neutral-900" : "border-neutral-200 bg-white dark:border-neutral-300";

const MIN_TILE = 192; // 12rem
const GAP = 12; // 0.75rem

/**
 * Sponsor tiles per row on wider screens: as many as fit at the smallest size, then
 * evened out so the rows match (6 that fit 4 across → 3 + 3; 5 → 3 + 2).
 */
export function tilesPerRow(count: number, width: number): number {
  const fit = Math.max(1, Math.floor((width + GAP) / (MIN_TILE + GAP)));
  const rows = Math.ceil(count / fit);
  return Math.ceil(count / rows);
}
