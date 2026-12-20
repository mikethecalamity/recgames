/** Small grey "Beta" after the RecGames name. Sized relative to the text it follows. */
export function Beta({ className = "text-[0.5em]" }: { className?: string }) {
  return (
    <span className={`ml-[0.35em] align-baseline font-medium italic tracking-normal text-neutral-400 dark:text-neutral-500 ${className}`}>
      Beta
    </span>
  );
}
