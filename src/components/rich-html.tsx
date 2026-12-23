"use client";

import { useLayoutEffect, useRef } from "react";
import type { richText } from "@/lib/rich-text";
import { ZoomPhotos } from "./photo-zoom";

type Rich = Pick<ReturnType<typeof richText>, "html" | "styled">;

/** Cleaned HTML from richText. One with its own <style> gets a shadow root, so its design and the site's can't touch each other. */
export function RichHtml({ html, styled }: Rich) {
  return (
    <ZoomPhotos>
      {styled ? <Sealed key="sealed" html={html} /> : <div className="rich-text" dangerouslySetInnerHTML={{ __html: html }} />}
    </ZoomPhotos>
  );
}

function Sealed({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null);
  const shown = useRef(html);
  // The server's page arrives with the shadow root made. Coming here from another page, it isn't: make it.
  useLayoutEffect(() => {
    const had = host.current!.shadowRoot;
    if (had && shown.current === html) return;
    (had ?? host.current!.attachShadow({ mode: "open" })).innerHTML = html;
    shown.current = html;
  }, [html]);
  return (
    // The box is outside the shadow root, where the page's own styles can't undo it
    <div className="overflow-x-auto [contain:layout_paint]">
      <div ref={host} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: `<template shadowrootmode="open">${html}</template>` }} />
    </div>
  );
}
