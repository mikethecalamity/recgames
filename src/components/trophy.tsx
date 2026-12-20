import { Fragment } from "react";

/** The season champion's mark: a small gold outline trophy that sits in a line of text. */
export function Trophy({ className = "", title = "Season champion" }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={title}
      className={`inline-block h-[1em] w-[1em] shrink-0 align-[-0.125em] text-amber-600 dark:text-amber-400 ${className}`}
    >
      <title>{title}</title>
      <path d="M8 21h8" />
      <path d="M12 17v4" />
      <path d="M7 4h10" />
      <path d="M17 4v8a5 5 0 0 1 -10 0v-8" />
      <path d="M5 9m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M19 9m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
    </svg>
  );
}

/** Text from the stats and history code, with each 🏆 drawn as the trophy icon. */
export function WithTrophies({ text }: { text: string }) {
  const parts = text.split("🏆");
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <Trophy />}
          {part}
        </Fragment>
      ))}
    </>
  );
}
