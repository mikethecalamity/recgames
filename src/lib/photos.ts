export const PHOTO_BUCKET = "player-photos";

/** Public URL for a player photo stored in Supabase Storage. */
export function photoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${PHOTO_BUCKET}/${path}`;
}

export function initials(first: string, last: string): string {
  return `${first.trim()[0] ?? ""}${last.trim()[0] ?? ""}`.toUpperCase() || "?";
}

/** The original picture a player photo was cropped from (kept so it can be re-cropped). */
export function sourcePath(photoPath: string): string {
  return photoPath.replace(/\.jpg$/, ".src.jpg");
}
