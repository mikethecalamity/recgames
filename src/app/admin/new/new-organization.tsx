"use client";

import Link from "next/link";
import { useState } from "react";
import { createOrganization } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { legalLink, SMS_CONSENT_TEXT } from "@/components/legal";
import { Card, Checkbox, Field, Input } from "@/components/ui";
import { slugify } from "@/lib/slug";

/** Name, address (from the name until edited, with a live preview) and the texting acknowledgement. */
export function NewOrganization() {
  const [name, setName] = useState("");
  const [address, setAddress] = useState<string | null>(null);
  const slug = slugify(address ?? name);
  return (
    <Card>
      <ActionForm action={createOrganization}>
        <Field label="Organization name">
          <Input name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Riverside Rec" required autoFocus />
        </Field>
        <Field label="Address" hint="Short and unique. Lowercase letters, numbers and dashes.">
          <Input
            name="slug"
            value={address ?? slugify(name)}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="riverside-rec"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
          />
        </Field>
        <p className="text-sm text-neutral-500">
          Your page will live at{" "}
          <span className="font-medium text-neutral-800 dark:text-neutral-200">recgames.app/{slug || "your-address"}</span>
        </p>
        <div>
          <Checkbox name="sms_ack" required label={SMS_CONSENT_TEXT} />
          <Link href="/sms" target="_blank" className={`ml-7 text-sm ${legalLink}`}>
            How texts work
          </Link>
        </div>
        <div className="flex justify-end">
          <SubmitButton>Create organization</SubmitButton>
        </div>
      </ActionForm>
    </Card>
  );
}
