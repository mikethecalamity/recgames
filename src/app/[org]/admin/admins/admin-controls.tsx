"use client";

import { useState, useTransition } from "react";
import type { AdminRole } from "@/lib/types";
import { cancelOrgInvite, removeOrgAdmin, resendOrgInvite, setOrgAdminRole } from "@/app/org-actions";

function useAction() {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ error?: string; message?: string } | null>(null);
  const run = (fn: () => Promise<{ error?: string; message?: string }>) =>
    start(async () => {
      setNote(null);
      setNote(await fn());
    });
  return { pending, note, run };
}

const linkButton = "rounded-lg px-2 py-1 text-sm hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800";

/** Owner-only controls on one admin row. */
export function AdminRowControls({
  orgId,
  userId,
  name,
  role,
  isYou,
  lastOwner,
}: {
  orgId: string;
  userId: string;
  name: string;
  role: AdminRole;
  isYou: boolean;
  /** The organization's only owner: can't be demoted or removed */
  lastOwner: boolean;
}) {
  const { pending, note, run } = useAction();
  const lastOwnerHint = "An organization needs at least one owner. Make someone else an owner first.";
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-1">
        {role === "admin" ? (
          <button
            type="button"
            disabled={pending}
            className={`${linkButton} text-emerald-700 dark:text-emerald-400`}
            onClick={() =>
              confirm(`Make ${name} an owner? Owners can add and remove admins.`) && run(() => setOrgAdminRole(orgId, userId, "owner"))
            }
          >
            Make owner
          </button>
        ) : (
          <button
            type="button"
            disabled={pending || lastOwner}
            title={lastOwner ? lastOwnerHint : undefined}
            className={linkButton}
            onClick={() =>
              confirm(
                isYou
                  ? "Make yourself an admin? You'll no longer be able to add or remove admins."
                  : `Make ${name} an admin? They'll no longer be able to add or remove admins.`,
              ) && run(() => setOrgAdminRole(orgId, userId, "admin"))
            }
          >
            Make admin
          </button>
        )}
        <button
          type="button"
          disabled={pending || lastOwner}
          title={lastOwner ? lastOwnerHint : undefined}
          className={`${linkButton} text-red-600 dark:text-red-400`}
          onClick={() =>
            confirm(
              isYou ? "Remove yourself from this organization? You'll lose access." : `Remove ${name} from this organization's admins?`,
            ) && run(() => removeOrgAdmin(orgId, userId))
          }
        >
          {isYou ? "Leave" : "Remove"}
        </button>
      </div>
      {lastOwner && <p className="text-right text-xs text-neutral-500">Only owner</p>}
      {note?.error && <p className="text-right text-xs text-red-600 dark:text-red-400">{note.error}</p>}
    </div>
  );
}

export function InviteRowControls({ orgId, email }: { orgId: string; email: string }) {
  const { pending, note, run } = useAction();
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        <button type="button" disabled={pending} className={linkButton} onClick={() => run(() => resendOrgInvite(orgId, email))}>
          Resend
        </button>
        <button
          type="button"
          disabled={pending}
          className={`${linkButton} text-red-600 dark:text-red-400`}
          onClick={() => run(() => cancelOrgInvite(orgId, email))}
        >
          Cancel
        </button>
      </div>
      {note?.error && <p className="text-right text-xs text-red-600 dark:text-red-400">{note.error}</p>}
      {note?.message && <p className="text-xs text-emerald-700 dark:text-emerald-400">{note.message}</p>}
    </div>
  );
}
