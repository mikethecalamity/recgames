"use client";

import { Icon } from "@/components/icon";
import { useState, useTransition } from "react";
import { setLeaguePrivate } from "@/app/[org]/admin/leagues/[league]/actions";
import { setSeasonArchived, setSeasonPrivate } from "@/app/[org]/admin/leagues/[league]/seasons/actions";
import { setVenueHidden } from "@/app/[org]/admin/venues/actions";
import { setOrgPrivate } from "@/app/org-actions";

function useRun() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.error) setError(r.error);
    });
  return { pending, error, run };
}

const lockClass =
  "rounded-lg border border-neutral-300 px-3 py-1 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800";

function LockButton({
  isPrivate,
  makePublic,
  makePrivate,
  save,
}: {
  isPrivate: boolean;
  makePublic: string;
  makePrivate: string;
  save: (isPrivate: boolean) => Promise<{ error?: string }>;
}) {
  const { pending, error, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
      <button
        type="button"
        disabled={pending}
        className={lockClass}
        onClick={() => confirm(isPrivate ? makePublic : makePrivate) && run(() => save(!isPrivate))}
      >
        {pending ? (
          "Saving…"
        ) : isPrivate ? (
          <>
            <Icon name="public" /> Make public
          </>
        ) : (
          <>
            <Icon name="lock" /> Make private
          </>
        )}
      </button>
    </span>
  );
}

export function OrgPrivacyButton({ orgId, isPrivate }: { orgId: string; isPrivate: boolean }) {
  return (
    <LockButton
      isPrivate={isPrivate}
      save={(p) => setOrgPrivate(orgId, p)}
      makePublic="Make this organization public? Anyone with the address can see it and its public seasons, and it can be found from the home page."
      makePrivate="Make this organization private? Only its admins and site admins will see it: players and captains won't be able to open its pages, and it can't be found from the home page."
    />
  );
}

export function LeaguePrivacyButton({ leagueId, isPrivate }: { leagueId: string; isPrivate: boolean }) {
  return (
    <LockButton
      isPrivate={isPrivate}
      save={(p) => setLeaguePrivate(leagueId, p)}
      makePublic="Make this league public? Anyone with the address can see it and its public seasons."
      makePrivate="Make this league private? Only its admins and site admins will see it: players and captains won't be able to open its pages."
    />
  );
}

export function SeasonPrivacyButton({ seasonId, isPrivate }: { seasonId: string; isPrivate: boolean }) {
  return (
    <LockButton
      isPrivate={isPrivate}
      save={(p) => setSeasonPrivate(seasonId, p)}
      makePublic="Make this season public? Anyone can see its teams and games."
      makePrivate="Make this season private? Only league admins will see it."
    />
  );
}

/** An open or crossed-out eye that saves on a tap. */
function EyeButton({ hidden, label, save }: { hidden: boolean; label: string; save: () => Promise<{ error?: string }> }) {
  const { pending, error, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
      <button
        type="button"
        disabled={pending}
        aria-label={label}
        aria-pressed={!hidden}
        title={label}
        onClick={() => run(save)}
        className={`rounded-lg p-2 transition hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800 ${
          hidden ? "text-neutral-400" : "text-emerald-600 dark:text-emerald-400"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {hidden && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </span>
  );
}

/** The eye in a season row: shown on public pages or hidden. */
export function VisibilityToggle({ seasonId, isPrivate }: { seasonId: string; isPrivate: boolean }) {
  return (
    <EyeButton
      hidden={isPrivate}
      label={isPrivate ? "Hidden from the public: tap to show it" : "Shown on public pages: tap to hide it"}
      save={() => setSeasonPrivate(seasonId, !isPrivate)}
    />
  );
}

/** The eye on a venue: whether new leagues and seasons can pick it. */
export function VenueEye({ orgId, venueId, hidden }: { orgId: string; venueId: string; hidden: boolean }) {
  return (
    <EyeButton
      hidden={hidden}
      label={hidden ? "Hidden from new leagues and seasons: tap to offer it" : "Offered to new leagues and seasons: tap to hide it"}
      save={() => setVenueHidden(orgId, venueId, !hidden)}
    />
  );
}

export function ArchiveButton({ seasonId, archived }: { seasonId: string; archived: boolean }) {
  const { pending, error, run } = useRun();
  const label = archived ? "Unarchive" : "Archive";
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
      <button
        type="button"
        disabled={pending}
        title={label}
        aria-label={label}
        className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-50 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
        onClick={() =>
          confirm(
            archived
              ? "Unarchive this season? It moves back to Active seasons and stays there until you archive it again."
              : "Archive this season? It moves to Past seasons. You can unarchive it any time.",
          ) && run(() => setSeasonArchived(seasonId, !archived))
        }
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" />
          {archived ? <path d="M12 17v-6m-2.5 2.5L12 11l2.5 2.5" /> : <path d="M10 12h4" />}
        </svg>
      </button>
    </span>
  );
}
