"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `onImages` when an image is pasted anywhere on the page (Ctrl+V / ⌘V):
 * a copied picture from a browser, or image files copied in Explorer/Finder.
 * Text pastes are left alone.
 */
export function usePasteImages(onImages: (files: File[]) => void, enabled = true) {
  const handler = useRef(onImages);
  useEffect(() => {
    handler.current = onImages;
  });

  useEffect(() => {
    if (!enabled) return;
    let count = 0;
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []).filter(
        (f) => f.type.startsWith("image/") || /\.(heic|heif|zip)$/i.test(f.name),
      );
      if (!files.length) return;
      e.preventDefault();
      // Copied pictures are all called "image.png"; give them distinct names
      handler.current(
        files.map((f) =>
          /^image\.(png|jpe?g|gif|webp)$/i.test(f.name)
            ? new File([f], `Pasted image ${++count}.${f.name.split(".").pop()}`, { type: f.type })
            : f,
        ),
      );
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [enabled]);
}
