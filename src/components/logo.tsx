import { photoUrl } from "@/lib/photos";

/** The mark beside a name in a list, as in RecDraft: its logo as it is, or its first two letters in a circle. */
export function LogoMark({ path, name }: { path?: string | null; name: string }) {
  if (path) {
    // eslint-disable-next-line @next/next/no-img-element -- storage URL
    return <img src={photoUrl(path)!} alt="" className="h-10 w-10 shrink-0 object-contain" />;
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

/** The logo big and washed out behind a public page, as behind RecDraft's draft board; nothing when there isn't one. */
export function Watermark({ path }: { path: string | null }) {
  if (!path) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 bg-contain bg-center bg-no-repeat opacity-[0.07] grayscale-[30%] dark:opacity-[0.09]"
      style={{ backgroundImage: `url(${photoUrl(path)})`, backgroundSize: "min(70vw, 70vh)" }}
    />
  );
}
