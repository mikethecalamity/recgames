import { richText } from "@/lib/rich-text";
import { fillSheets } from "@/lib/sheet-html";
import { cachedSheet } from "@/lib/sheets";
import { RichHtml } from "./rich-html";

/** What an admin wrote (text or HTML, its Google Sheet rows filled in), cleaned and styled like the rest of the site (or with its own <style>). Server only. */
export async function RichText({ source }: { source: string }) {
  const { html, styled } = richText((await fillSheets(source, cachedSheet)).source);
  return <RichHtml html={html} styled={styled} />;
}
