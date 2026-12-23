"use client";

import { useState, useTransition } from "react";
import { cancelOrgAddress, requestOrgAddress } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { OrgAddressCheck } from "@/components/org-address-check";
import { Card, Field, Input } from "@/components/ui";
import { slugify } from "@/lib/slug";

const link = "text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400";

/** The organization's web address: greyed out, changed by asking a site admin. */
export function OrgAddress({ orgId, slug, requested }: { orgId: string; slug: string; requested: string | null }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const next = slugify(typed);
  return (
    <Card title="Web address">
      <div className="space-y-2">
        <Input
          aria-label="Web address"
          value={`recgames.app/${slug}`}
          disabled
          className="cursor-not-allowed bg-neutral-100! text-neutral-500 dark:bg-neutral-800!"
        />
        {requested ? (
          <p className="text-sm text-neutral-500">
            You asked for <span className="font-medium text-neutral-800 dark:text-neutral-200">recgames.app/{requested}</span>. We&apos;ll
            email you when it&apos;s decided.{" "}
            <button
              type="button"
              disabled={pending}
              className={link}
              onClick={() =>
                start(async () => {
                  setOpen(false);
                  setError((await cancelOrgAddress(orgId)).error);
                })
              }
            >
              Cancel request
            </button>
          </p>
        ) : (
          !open && (
            <button type="button" className={link} onClick={() => setOpen(true)}>
              Request a change
            </button>
          )
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
      {open && !requested && (
        <ActionForm action={requestOrgAddress.bind(null, orgId)}>
          <Field label="New address">
            <Input
              name="slug"
              required
              autoFocus
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <span className="block break-all text-xs text-neutral-500">recgames.app/{next || "…"}</span>
          </Field>
          <OrgAddressCheck slug={next} orgId={orgId} />
          <Field label="Why? (optional)">
            <Input name="reason" maxLength={500} autoComplete="off" />
          </Field>
          <p className="text-sm text-neutral-500">Links to the old address will keep working.</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-2 text-sm font-medium text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <SubmitButton>Send request</SubmitButton>
          </div>
        </ActionForm>
      )}
    </Card>
  );
}
