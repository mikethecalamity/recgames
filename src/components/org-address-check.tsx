"use client";

import { useEffect, useState } from "react";
import { checkOrgAddress } from "@/app/org-actions";

/** Says whether an organization address is free, shortly after typing stops. */
export function OrgAddressCheck({ slug, orgId }: { slug: string; orgId?: string }) {
  const [checked, setChecked] = useState<{ slug: string; error?: string } | null>(null);
  useEffect(() => {
    if (!slug) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const { error } = await checkOrgAddress(slug, orgId);
        if (!stale) setChecked({ slug, error });
      } catch {} // it's checked again when the form is sent
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [slug, orgId]);
  if (!slug || checked?.slug !== slug) return null;
  return (
    <p role="status" className={`text-sm ${checked.error ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400"}`}>
      {checked.error ?? "✓ That address is free."}
    </p>
  );
}
