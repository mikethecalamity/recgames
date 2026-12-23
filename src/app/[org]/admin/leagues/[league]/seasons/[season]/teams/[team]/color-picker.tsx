"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Input } from "@/components/ui";
import { hexColor } from "@/lib/hex-color";

const SWATCHES = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899", "#6b7280"];
const ring =
  "peer-checked:ring-2 peer-checked:ring-emerald-500 peer-checked:ring-offset-2 peer-focus-visible:ring-2 dark:peer-checked:ring-offset-neutral-950";

/** A team's color: a swatch, the color wheel, or a hex code. The hex box is what the form saves. */
export function ColorPicker({ color }: { color: string | null }) {
  const [hex, setHex] = useState(color ?? "");
  const wheel = useRef<HTMLInputElement>(null);
  const picked = hexColor(hex);
  // The form reads its boxes as soon as something changes, so the hex box has to be right by then
  const set = (v: string) => flushSync(() => setHex(v));

  // Closing the wheel saves: React only hears it move
  useEffect(() => {
    const el = wheel.current!;
    const save = () => el.form?.requestSubmit();
    el.addEventListener("change", save);
    return () => el.removeEventListener("change", save);
  }, []);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-medium">Color</legend>
      <div className="flex flex-wrap gap-2">
        <label className="cursor-pointer">
          <input type="radio" name="swatch" checked={!hex.trim()} onChange={() => set("")} className="peer sr-only" />
          <span
            className={`flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-neutral-400 text-xs text-neutral-500 ${ring}`}
          >
            None
          </span>
        </label>
        {SWATCHES.map((c) => (
          <label key={c} className="cursor-pointer">
            <input type="radio" name="swatch" checked={picked === c} onChange={() => set(c)} className="peer sr-only" aria-label={c} />
            <span className={`block h-9 w-9 rounded-full ${ring}`} style={{ backgroundColor: c }} />
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          ref={wheel}
          type="color"
          aria-label="Color wheel"
          value={picked ?? "#888888"}
          onChange={(e) => setHex(e.target.value)}
          className="h-10 w-10 shrink-0 cursor-pointer rounded-lg border border-neutral-300 bg-transparent p-0.5 dark:border-neutral-700"
        />
        <Input
          name="color"
          aria-label="Hex code"
          placeholder="#1a73e8"
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          className="!w-32 font-mono"
          value={hex}
          onChange={(e) => setHex(e.target.value)}
          onBlur={() => picked && picked !== hex && set(picked)}
        />
      </div>
    </fieldset>
  );
}
