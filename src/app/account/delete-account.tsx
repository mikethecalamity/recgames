"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { typedNameMatches } from "@/lib/accounts";
import { deleteMyAccount } from "./actions";

/** Delete account: blocked while they're the only owner of a league; otherwise type your name to confirm. */
export function DeleteAccount({
  name,
  soleOwner,
  siteAdmin,
  needsPassword,
}: {
  name: string;
  /** No recent login link: ask for the password before deleting */
  needsPassword: boolean;
  soleOwner: { name: string; slug: string }[];
  siteAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [current, setCurrent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => {
    setOpen(false);
    setTyped("");
    setCurrent("");
    setError(null);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 sm:w-auto"
      >
        Delete account
      </button>
    );
  }

  const cancel = (
    <button
      type="button"
      onClick={close}
      className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
    >
      Cancel
    </button>
  );

  if (siteAdmin) {
    return (
      <div className="space-y-3 rounded-xl border border-red-200 p-4 dark:border-red-900">
        <p className="text-sm">Site admin accounts can&apos;t be deleted here. Remove this account as a site admin first.</p>
        {cancel}
      </div>
    );
  }

  if (soleOwner.length) {
    return (
      <div className="space-y-3 rounded-xl border border-red-200 p-4 dark:border-red-900">
        <p className="text-sm">
          You can&apos;t delete your account until you transfer ownership. You&apos;re the only owner of{" "}
          {soleOwner.length === 1 ? "this league" : "these leagues"}:
        </p>
        <ul className="list-disc space-y-1 pl-6 text-sm">
          {soleOwner.map((l) => (
            <li key={l.slug}>
              <Link href={`/${l.slug}/admin/admins`} className="font-medium text-emerald-700 hover:underline dark:text-emerald-400">
                {l.name}
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-sm text-neutral-500">Make another admin an owner on each league&apos;s Admins page, then come back.</p>
        {cancel}
      </div>
    );
  }

  const matches = typedNameMatches(typed, name);
  return (
    <form
      className="space-y-3 rounded-xl border border-red-200 p-4 dark:border-red-900"
      onSubmit={(e) => {
        e.preventDefault();
        if (!matches) return setError("Type it exactly as shown.");
        start(async () => {
          setError(null);
          const r = await deleteMyAccount(typed, current);
          if (r?.error) setError(r.error);
        });
      }}
    >
      <p className="text-sm">This deletes your login for good. Your leagues stay, run by their other owners.</p>
      <p className="text-sm font-medium">Type your name exactly as below to delete your account.</p>
      <input
        value={name}
        readOnly
        tabIndex={-1}
        aria-label="Your name"
        className="w-full rounded-lg border border-neutral-200 bg-neutral-100 px-3 py-2 text-neutral-500 select-none dark:border-neutral-800 dark:bg-neutral-900"
      />
      <input
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setError(null);
        }}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={name}
        aria-label="Type your name"
        className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
      />
      {needsPassword && (
        <input
          type="password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            setError(null);
          }}
          autoComplete="current-password"
          placeholder="Your password"
          aria-label="Your password"
          className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base dark:border-neutral-700 dark:bg-neutral-900"
        />
      )}
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!matches || (needsPassword && !current) || pending}
          className="rounded-lg bg-red-600 px-6 py-2.5 text-base font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {pending ? "Deleting…" : "Delete"}
        </button>
        {cancel}
      </div>
    </form>
  );
}
