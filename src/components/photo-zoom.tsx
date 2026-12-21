"use client";

import { useEffect, useState } from "react";

/** A photo that pops out bigger over a dimmed page when clicked; click anywhere or Escape to shrink it back. */
export function ZoomablePhoto({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (!zoomed) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setZoomed(false);
    };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [zoomed]);

  return (
    <>
      <button
        type="button"
        onClick={() => setZoomed(true)}
        aria-label={`See ${alt} bigger`}
        title="See bigger"
        className="cursor-zoom-in rounded-full"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- Supabase Storage photo */}
        <img src={src} alt="" className={className} />
      </button>
      {zoomed && (
        <div
          className="fixed inset-0 z-[60] flex cursor-zoom-out items-center justify-center bg-black/75 p-6"
          onClick={(e) => {
            e.stopPropagation();
            setZoomed(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label={alt}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Supabase Storage photo */}
          <img
            src={src}
            alt={alt}
            className="max-h-[80vh] w-[min(80vw,28rem)] rounded-2xl object-cover shadow-2xl motion-safe:animate-[zoom-in_150ms_ease-out]"
          />
        </div>
      )}
    </>
  );
}
