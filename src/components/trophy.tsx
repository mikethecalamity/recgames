import { Fragment } from "react";
import { Icon } from "./icon";

/** The season champion's mark: a small gold outline trophy that sits in a line of text. */
export function Trophy({ className = "", title = "Season champion" }: { className?: string; title?: string }) {
  return <Icon name="trophy" title={title} className={`text-amber-600 dark:text-amber-400 ${className}`} />;
}

/** Text with each 🏆 drawn as the trophy and each 🔗 as the package deal link: the stats and history code writes them that way. */
export function WithIcons({ text }: { text: string }) {
  return (
    <>
      {text.split(/(🏆|🔗)/u).map((part, i) => (
        <Fragment key={i}>{part === "🏆" ? <Trophy /> : part === "🔗" ? <Icon name="link" title="Package deal" /> : part}</Fragment>
      ))}
    </>
  );
}
