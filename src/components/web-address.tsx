"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Field, Input } from "@/components/ui";
import { slugify } from "@/lib/slug";
import type { FormState } from "@/lib/types";

const slugInput = { autoCapitalize: "none", autoComplete: "off", spellCheck: false } as const;

/** The whole address, as it's typed. `base` is the path it sits under, like "/riverside". */
function Shown({ base, slug }: { base: string; slug: string }) {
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

/** Changes a season's or league's web address. Its button shows once the address is different. */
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
  const next = slugify(typed);
  return (
    <ActionForm action={action} className="space-y-2">
      <Field label="Web address">
        <Input name="slug" required {...slugInput} value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Shown base={base} slug={next} />
      </Field>
      {next && next !== slug && (
        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton>Change address</SubmitButton>
          <span className="text-sm text-neutral-500">Links to the old address will keep working.</span>
        </div>
      )}
    </ActionForm>
  );
}
