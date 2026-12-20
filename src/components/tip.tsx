"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { WithTrophies } from "./trophy";

/**
 * A number with the details behind it: hover (computers) or tap (phones) shows a small list,
 * like the seasons behind "3 times". The bubble floats above the page, so it never makes a
 * scrolling box grow a scrollbar or get cut off.
 */
export function Tip({ lines, children, align = "right" }: { lines?: string[]; children: ReactNode; align?: "left" | "right" }) {
  const [tapped, setTapped] = useState(false);
  const [hover, setHover] = useState(false);
  const [at, setAt] = useState<{ top: number; left?: number; right?: number; up: boolean } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const open = tapped || hover;

  const place = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const up = r.bottom + 240 > window.innerHeight && r.top > 240;
    setAt({
      top: up ? r.top - 4 : r.bottom + 4,
      up,
      ...(align === "right" ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, r.left) }),
    });
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "pointerdown" && ref.current?.contains(e.target as Node)) return;
      setTapped(false);
      setHover(false);
    };
    document.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  if (!lines?.length) return <>{children}</>;
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-expanded={open}
        onClick={() => {
          place();
          setTapped((t) => !t);
        }}
        onPointerEnter={(e) => {
          if (e.pointerType !== "mouse") return;
          place();
          setHover(true);
        }}
        onPointerLeave={(e) => e.pointerType === "mouse" && setHover(false)}
        className="inline-flex cursor-help items-center gap-1"
      >
        {children}
      </button>
      {open &&
        at &&
        createPortal(
          <span
            role="tooltip"
            style={{ position: "fixed", top: at.top, left: at.left, right: at.right, transform: at.up ? "translateY(-100%)" : undefined }}
            className="pointer-events-none z-[70] block w-max min-w-32 max-w-64 rounded-lg bg-neutral-900 px-3 py-2 text-left text-xs font-normal text-white shadow-lg dark:bg-neutral-100 dark:text-neutral-900"
          >
            <span className="block space-y-0.5">
              {lines.map((l, i) => (
                <span key={i} className="block whitespace-pre">
                  <WithTrophies text={l} />
                </span>
              ))}
            </span>
          </span>,
          document.body,
        )}
    </>
  );
}
