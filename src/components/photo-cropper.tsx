"use client";

import { useEffect, useRef, useState } from "react";
import type { Crop } from "@/lib/resize-image";

const BOX = 360; // longest side of the preview on desktop, px

/**
 * "Position the photo": drag the circle over the part of the picture to keep,
 * and zoom with the slider. Returns the square crop in source pixels.
 */
export function PhotoCropper({
  bitmap,
  initial,
  onSave,
  onCancel,
}: {
  bitmap: ImageBitmap;
  initial?: Crop;
  onSave: (crop: Crop) => void;
  onCancel: () => void;
}) {
  // Fits a phone screen too
  const [box] = useState(() => Math.min(BOX, window.innerWidth - 80));
  const scale = Math.min(box / bitmap.width, box / bitmap.height);
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const max = Math.min(w, h);

  // Circle in preview pixels: top-left corner and diameter
  const [circle, setCircle] = useState(() => {
    if (initial) return { x: initial.x * scale, y: initial.y * scale, d: Math.min(max, initial.size * scale) };
    return { x: (w - max) / 2, y: (h - max) / 2, d: max };
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    ctx?.drawImage(bitmap, 0, 0, w, h);
  }, [bitmap, w, h]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const clamp = (c: { x: number; y: number; d: number }) => ({
    d: c.d,
    x: Math.min(Math.max(0, c.x), w - c.d),
    y: Math.min(Math.max(0, c.y), h - c.d),
  });

  function zoom(d: number) {
    // Keep the circle's center where it is
    setCircle((c) => clamp({ d, x: c.x + (c.d - d) / 2, y: c.y + (c.d - d) / 2 }));
  }

  const zoomLevel = max / circle.d; // 1 = whole short side

  // Scroll wheel (or two-finger trackpad scroll) over the picture zooms too.
  // React's onWheel can't stop the page from scrolling, so listen directly.
  const zoomBy = useRef<(deltaY: number) => void>(() => {});
  useEffect(() => {
    zoomBy.current = (deltaY: number) => {
      setCircle((c) => {
        const level = Math.min(4, Math.max(1, (max / c.d) * Math.exp(-deltaY * 0.0001875)));
        const d = max / level;
        return clamp({ d, x: c.x + (c.d - d) / 2, y: c.y + (c.d - d) / 2 });
      });
    };
  });
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomBy.current(e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal
      aria-label="Position the photo"
    >
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-4 shadow-xl sm:p-6 dark:bg-neutral-900">
        <div>
          <h2 className="text-lg font-semibold">Position the photo</h2>
          <p className="text-sm text-neutral-500">Drag the circle onto their face. Zoom with the slider or your scroll wheel.</p>
        </div>
        <div className="flex justify-center">
          <div ref={area} className="relative touch-none select-none overflow-hidden rounded-lg" style={{ width: w, height: h }}>
            <canvas ref={canvas} width={w} height={h} className="block" />
            <div
              className="absolute cursor-move rounded-full ring-2 ring-white"
              style={{
                left: circle.x,
                top: circle.y,
                width: circle.d,
                height: circle.d,
                boxShadow: "0 0 0 9999px rgba(0,0,0,0.55)",
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { px: e.clientX, py: e.clientY, x: circle.x, y: circle.y };
              }}
              onPointerMove={(e) => {
                const start = drag.current;
                if (!start) return;
                setCircle((c) => clamp({ d: c.d, x: start.x + e.clientX - start.px, y: start.y + e.clientY - start.py }));
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
            />
          </div>
        </div>
        <label className="flex items-center gap-3 text-sm">
          <span className="text-neutral-500">Zoom</span>
          <input
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={zoomLevel}
            onChange={(e) => zoom(max / Number(e.target.value))}
            className="flex-1 accent-emerald-600"
          />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-lg px-4 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave({ x: circle.x / scale, y: circle.y / scale, size: circle.d / scale })}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            Use photo
          </button>
        </div>
      </div>
    </div>
  );
}
