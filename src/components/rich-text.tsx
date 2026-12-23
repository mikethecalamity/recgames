import { richText } from "@/lib/rich-text";

/** What an admin wrote (text or HTML), cleaned and styled like the rest of the site. Server only. */
export function RichText({ source }: { source: string }) {
  return <div className="rich-text" dangerouslySetInnerHTML={{ __html: richText(source).html }} />;
}
