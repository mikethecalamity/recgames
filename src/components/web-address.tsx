"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { Field, Input } from "@/components/ui";
import { slugify } from "@/lib/slug";
import type { FormState } from "@/lib/types";

export const slugInput = { autoCapitalize: "none", autoComplete: "off", spellCheck: false } as const;

/** The whole address, as it's typed. `base` is the path it sits under, like "/riverside". */
export function Shown({ base, slug }: { base: string; slug: string }) {
  return (
    <span className="block break-all text-xs text-neutral-500">
      recgames.app{base}/{slug || "…"}
    </span>
  );
}

/** Name + web address for something new. The address follows the name until it's edited (RecDraft's season form). */
export function NameAddress({ base, field, placeholder }: { base: string; field: string; placeholder: string }) {
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <>
      <Field label="Name">
        <Input name="name" required placeholder={placeholder} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Web address">
        <Input name={field} {...slugInput} value={typed ?? slugify(name)} onChange={(e) => setTyped(e.target.value || null)} />
        <Shown base={base} slug={slugify(typed ?? name)} />
      </Field>
    </>
  );
}

/** Boxes inside a settings form that saves by itself, but that wait for a button of their own. */
export function OwnButton({ onEnter, children }: { onEnter: () => void; children: ReactNode }) {
  return (
    <div
      className="space-y-2"
      onChange={(e) => e.stopPropagation()}
      onBlur={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        onEnter();
      }}
    >
      {children}
    </div>
  );
}

/** Changes a season's or league's web address. Its button shows once the address is different. Not a <form>: it sits inside one. */
export function AddressForm({
  action,
  base,
  slug,
}: {
  action: (state: FormState, fd: FormData) => Promise<FormState>;
  base: string;
  slug: string;
}) {
  const [typed, setTyped] = useState(slug);
  const [state, run] = useActionState(action, undefined);
  const [pending, start] = useTransition();
  const next = slugify(typed);
  const changed = !!next && next !== slug;
  function save(confirmed?: string) {
    const fd = new FormData();
    fd.set("slug", typed);
    if (confirmed) fd.set("confirmed", confirmed);
    start(() => run(fd));
  }
  return (
    <OwnButton onEnter={() => changed && !pending && save()}>
      <Field label="Web address">
        <Input {...slugInput} value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Shown base={base} slug={next} />
      </Field>
      {changed && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={() => save()}
            className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}
          >
            {pending ? "Saving…" : "Change address"}
          </button>
          <span className="text-sm text-neutral-500">Links to the old address will keep working.</span>
        </div>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      {state?.confirm && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
          <p>{state.confirm.text}</p>
          <button
            type="button"
            disabled={pending}
            onClick={() => save(state.confirm!.value)}
            className={`${btn} border border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800`}
          >
            Use it anyway
          </button>
        </div>
      )}
    </OwnButton>
  );
}

export const btn = "rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50";
