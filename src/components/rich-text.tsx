import { fillGoogle } from "@/lib/google-content";
import { richText } from "@/lib/rich-text";
import { RichHtml } from "./rich-html";

/** What an admin wrote (text, Markdown or HTML, its Google Docs and Sheets filled in), cleaned and styled like the rest of the site (or with its own <style>). Server only. */
export async function RichText({ source }: { source: string }) {
  const { html, styled } = richText((await fillGoogle(source)).source);
  return <RichHtml html={html} styled={styled} />;
}
