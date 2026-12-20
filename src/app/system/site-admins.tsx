"use client";

import { useState, useTransition } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { addSiteAdmin, removeSiteAdmin } from "./actions";

type Admin = { email: string; name: string | null; from_settings: boolean; added_by: string | null };

/** The people who can see every league; add by email, remove (except ones in the setting). */
export function SiteAdmins({ me, admins }: { me: string; admins: Admin[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
        {admins.map((a) => (
          <li key={a.email} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>
              <span className="font-medium">{a.name ?? a.email}</span>
              {a.email === me && <span className="text-neutral-500"> (you)</span>}
              {a.name && <span className="block text-xs text-neutral-500">{a.email}</span>}
              <span className="block text-xs text-neutral-500">
                {a.from_settings ? (
                  <span className="font-semibold text-amber-600 dark:text-amber-400">Founder</span>
                ) : a.added_by ? (
                  `Added by ${a.added_by}`
                ) : (
                  "Added"
                )}
                {!a.from_settings && !a.name && " · hasn't finished setup"}
              </span>
            </span>
            {!a.from_settings && (
              <button
                type="button"
                disabled={pending}
                onClick={() =>
                  confirm(`Remove ${a.email} as a site admin? They'll lose access to leagues that aren't theirs.`) &&
                  start(async () => {
                    setError(null);
                    const r = await removeSiteAdmin(a.email);
                    if (r.error) setError(r.error);
                  })
                }
                className="rounded-lg px-3 py-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950"
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <ActionForm action={addSiteAdmin} className="space-y-2" resetOnSuccess>
        <label className="block text-sm font-medium" htmlFor="site-admin-email">
          Add a site admin
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="site-admin-email"
            name="email"
            type="email"
            required
            autoCapitalize="none"
            placeholder="name@example.com"
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
          />
          <SubmitButton>Add &amp; email link</SubmitButton>
        </div>
        <p className="text-xs text-neutral-500">They can see and change every league on the site, including contact info.</p>
      </ActionForm>
    </div>
  );
}
