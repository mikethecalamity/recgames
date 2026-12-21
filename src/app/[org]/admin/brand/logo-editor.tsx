"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PHOTO_BUCKET, photoUrl } from "@/lib/photos";
import { resizeLogo } from "@/lib/resize-image";
import { createClient } from "@/lib/supabase/client";
import { createImageUpload, setLogo } from "./actions";
import type { BrandLevel } from "./level";

/**
 * The logo of an organization, a league or a season. A league or season without its own shows the one above it
 * (`inherited`), and can go back to it.
 */
export function LogoEditor({
  level,
  id,
  logoPath,
  inherited,
}: {
  level: BrandLevel;
  id: string;
  logoPath: string | null;
  inherited?: string | null;
}) {
  const own = photoUrl(logoPath);
  const url = own ?? photoUrl(inherited);
  const above = level === "season" ? "league" : "organization";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const save = (path: string | null) => setLogo(level, id, path);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const blob = await resizeLogo(file);
      const ticket = await createImageUpload(level, id, "logo");
      if ("error" in ticket) throw new Error(ticket.error);
      const { error: uploadError } = await createClient()
        .storage.from(PHOTO_BUCKET)
        .uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: "image/png" });
      if (uploadError) throw new Error("Upload failed.");
      const saved = await save(ticket.path);
      if (saved.error) throw new Error(saved.error);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    }
    setBusy(false);
  }

  async function remove() {
    if (!confirm(level === "org" ? "Remove the logo?" : `Use the ${above}'s logo instead?`)) return;
    setBusy(true);
    const r = await save(null);
    setBusy(false);
    if (r.error) setError(r.error);
    else router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- storage URL
          <img src={url} alt="Logo" className="h-full w-full object-contain p-1" />
        ) : (
          <span className="text-xs text-neutral-400">No logo</span>
        )}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label
            className={`cursor-pointer rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800 ${busy ? "pointer-events-none opacity-50" : ""}`}
          >
            {busy ? "Saving…" : own ? "Replace logo" : "Upload logo"}
            <input
              type="file"
              accept="image/*,.heic,.heif"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) upload(f);
              }}
            />
          </label>
          {own && !busy && (
            <button
              type="button"
              onClick={remove}
              className="rounded-lg px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
            >
              {level === "org" ? "Remove" : `Same as the ${above}`}
            </button>
          )}
        </div>
        <p className="text-xs text-neutral-500">
          {level === "org"
            ? "Shown next to the organization's name. Leagues and seasons without their own use it."
            : own
              ? `This ${level}'s own logo.`
              : `Same as the ${above}. Upload one to use it for this ${level} only.`}{" "}
          A PNG with a clear background looks best.
        </p>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </div>
  );
}
