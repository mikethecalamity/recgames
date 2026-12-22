/** A choice as its own rounded chip, filled when picked. */
export const chipClass = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
    on
      ? "border-emerald-600 bg-emerald-600 text-white"
      : "border-neutral-300 text-neutral-600 hover:border-emerald-500 dark:border-neutral-700 dark:text-neutral-300"
  }`;
