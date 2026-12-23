"use client";

import { useActionState, useState, useTransition } from "react";
import { cancelOrgAddress, requestOrgAddress } from "@/app/org-actions";
import { OrgAddressCheck } from "@/components/org-address-check";
import { Field, Input } from "@/components/ui";
import { btn, OwnButton, Shown, slugInput } from "@/components/web-address";
import { slugify } from "@/lib/slug";

/** The organization's web address, under its name like a league's. A different one is asked for: a site admin approves it. */
export function OrgAddress({ orgId, slug, requested }: { orgId: string; slug: string; requested: string | null }) {
  const [typed, setTyped] = useState(slug);
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState<string>();
  const [state, run] = useActionState(requestOrgAddress.bind(null, orgId), undefined);
  const [cancelError, setCancelError] = useState<string>();
  const [pending, start] = useTransition();
  const next = slugify(typed);
  const changed = !requested && !!next && next !== slug;
  const error = cancelError ?? (sent === typed ? state?.error : undefined); // not for an address typed since
  function send() {
    const fd = new FormData();
    fd.set("slug", typed);
    fd.set("reason", reason);
    setCancelError(undefined);
    setSent(typed);
    start(() => run(fd));
  }
  return (
    <OwnButton onEnter={() => changed && !pending && send()}>
      <Field label="Web address">
        <Input {...slugInput} value={requested ? slug : typed} disabled={!!requested} onChange={(e) => setTyped(e.target.value)} />
        <Shown base="" slug={requested ? slug : next} />
      </Field>
      {changed && (
        <>
          <OrgAddressCheck slug={next} orgId={orgId} />
          <Field label="Why? (optional)">
            <Input value={reason} maxLength={500} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={pending} onClick={send} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>
              {pending ? "Sending…" : "Request to change"}
            </button>
            <span className="text-sm text-neutral-500">We approve it first. Links to the old address will keep working.</span>
          </div>
        </>
      )}
      {requested && (
        <p className="text-sm text-neutral-500">
          You asked for <span className="font-medium text-neutral-800 dark:text-neutral-200">recgames.app/{requested}</span>. We&apos;ll
          email you when it&apos;s decided.{" "}
          <button
            type="button"
            disabled={pending}
            className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-400"
            onClick={() =>
              start(async () => {
                setTyped(slug);
                setReason("");
                setSent(undefined);
                setCancelError((await cancelOrgAddress(orgId)).error);
              })
            }
          >
            Cancel request
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </OwnButton>
  );
}
