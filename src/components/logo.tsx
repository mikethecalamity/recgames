import { photoUrl } from "@/lib/photos";

/** A logo next to a page's name; nothing when there isn't one. */
export function Logo({ path }: { path: string | null }) {
  if (!path) return null;
  // eslint-disable-next-line @next/next/no-img-element -- storage URL
  return <img src={photoUrl(path)!} alt="" className="h-12 w-12 shrink-0 object-contain" />;
}
