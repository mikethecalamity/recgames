"use client";

import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";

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

/** Opens any `<img data-zoom>` inside it large over the whole page (richText makes them buttons). Click anywhere, X or Escape closes it. */
export function ZoomPhotos({ children }: { children: ReactNode }) {
  const [photo, setPhoto] = useState<{ src: string; alt: string } | null>(null);
  function open(e: SyntheticEvent) {
    const img = e.nativeEvent.composedPath()[0]; // the target itself, even in a shadow root
    if (!(img instanceof HTMLImageElement) || !("zoom" in img.dataset)) return;
    e.preventDefault(); // Space scrolls, and a link or summary around it would act too
    setPhoto({ src: img.dataset.zoom || img.src, alt: img.alt });
  }
  return (
    <div onClick={open} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && open(e)}>
      {children}
      {photo && <LargePhoto {...photo} onClose={() => setPhoto(null)} />}
    </div>
  );
}

function LargePhoto({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog
      ref={dialog}
      aria-label={alt.trim() || "Photo"}
      onCancel={(e) => e.stopPropagation()} // React passes these up to the page editor's own dialog
      onClose={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onClick={() => dialog.current?.close()}
      className="fixed inset-0 h-dvh max-h-none w-screen max-w-none cursor-zoom-out bg-black/90 p-4 text-white"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a picture on another site */}
      <img src={src} alt={alt} className="size-full object-contain motion-safe:animate-[zoom-in_150ms_ease-out]" />
      <button
        type="button"
        aria-label="Close"
        className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-full bg-black/70 text-xl"
      >
        ✕
      </button>
    </dialog>
  );
}
