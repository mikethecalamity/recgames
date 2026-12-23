import { photoUrl } from "@/lib/photos";

/** The round mark beside a name in a list: its logo, or its first two letters. */
export function LogoMark({ path, name }: { path?: string | null; name: string }) {
  if (path) {
    // White behind it, so a dark logo shows on the dark theme too
    // eslint-disable-next-line @next/next/no-img-element -- storage URL
    return <img src={photoUrl(path)!} alt="" className="h-10 w-10 shrink-0 rounded-full bg-white object-contain" />;
  }
  return (
    <span
      aria-hidden
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
    >
      {name.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** A logo next to a page's name; nothing when there isn't one. */
export function Logo({ path }: { path: string | null }) {
  if (!path) return null;
  // eslint-disable-next-line @next/next/no-img-element -- storage URL
  return <img src={photoUrl(path)!} alt="" className="h-12 w-12 shrink-0 object-contain" />;
}
