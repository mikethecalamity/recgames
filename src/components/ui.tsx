import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

const inputClass = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

export function Select({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={`${inputClass} ${props.className ?? ""}`}>
      {children}
    </select>
  );
}

export function Checkbox({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="checkbox" {...props} className="mt-1 h-4 w-4 accent-emerald-600" />
      <span>
        <span className="text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
      </span>
    </label>
  );
}

/** An on/off setting as a sliding switch: label on the left, switch on the right. */
export function Switch({
  label,
  hint,
  badge,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: string; badge?: string }) {
  return (
    <label className={`flex items-start justify-between gap-4 ${props.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
      <span>
        <span className="text-sm font-medium">
          {label}
          {badge && (
            <span className="ml-2 rounded-full bg-neutral-200 px-2 py-0.5 text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
              {badge}
            </span>
          )}
        </span>
        {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" role="switch" {...props} className="peer sr-only" />
        <span
          aria-hidden
          className="h-6 w-11 rounded-full bg-neutral-300 transition-colors peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 peer-focus-visible:ring-offset-2 dark:bg-neutral-700 dark:peer-focus-visible:ring-offset-neutral-950"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5"
        />
      </span>
    </label>
  );
}

/** A setting that isn't built yet: a greyed-out switch marked "Coming soon". */
export function ComingSoon({ label, hint }: { label: string; hint?: string }) {
  return <Switch label={label} hint={hint} badge="Coming soon" disabled title="Coming soon" />;
}

export function Radio({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3">
      <input type="radio" {...props} className="mt-1 h-4 w-4 accent-emerald-600" />
      <span>
        <span className="text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
      </span>
    </label>
  );
}

/** `action`: a small button in the top right corner */
export function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-neutral-200 p-4 sm:p-6 dark:border-neutral-800">
      {action ? (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          {action}
        </div>
      ) : (
        title && <h2 className="text-lg font-semibold">{title}</h2>
      )}
      {children}
    </section>
  );
}

export function Page({
  title,
  back,
  actions,
  wide = false,
  children,
}: {
  title: string;
  /** Use the whole screen on desktop (schedules, standings and brackets) */
  wide?: boolean;
  back?: { href: string; label: string };
  /** Shown at the right end of the title line */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className={`mx-auto w-full ${wide ? "max-w-[1800px] sm:px-6" : "max-w-2xl"} space-y-6 px-4 py-8`}>
      {back && (
        <a href={back.href} className="text-sm text-neutral-500 hover:underline">
          ← {back.label}
        </a>
      )}
      {actions ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{title}</h1>
          {actions}
        </div>
      ) : (
        <h1 className="text-2xl font-bold">{title}</h1>
      )}
      {children}
    </main>
  );
}
