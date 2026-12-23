import { richText } from "@/lib/rich-text";
import { RichHtml } from "./rich-html";

/** What an admin wrote (text or HTML), cleaned and styled like the rest of the site (or with its own <style>). Server only. */
export function RichText({ source }: { source: string }) {
  const { html, styled } = richText(source);
  return <RichHtml html={html} styled={styled} />;
}
