"use client";

import { useState, useTransition } from "react";
import { startMultipleLeagues, stopMultipleLeagues } from "@/app/org-actions";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Switch } from "@/components/ui";
import { NameAddress } from "@/components/web-address";

/** The Multiple leagues switch. Turning it on asks what to call the league the organization has now. */
export function MultipleLeagues({ orgId, orgSlug, on }: { orgId: string; orgSlug: string; on: boolean }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function change(next: boolean) {
    setError("");
    if (next) return setAsking(true);
    if (!on) return setAsking(false);
    start(async () => {
      try {
        setError((await stopMultipleLeagues(orgId)).error ?? "");
      } catch {
        setError("Couldn't reach the server. Check your connection and try again.");
      }
    });
  }
  return (
    <Card title="Leagues">
      <Switch
        label="Multiple leagues"
        hint="Run more than one league, each with its own seasons."
        checked={on ? !pending : asking}
        disabled={pending}
        onChange={(e) => change(e.target.checked)}
      />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {!on && asking && (
        <ActionForm
          action={startMultipleLeagues.bind(null, orgId)}
          className="space-y-4 border-t border-neutral-200 pt-4 dark:border-neutral-800"
        >
          <p className="text-sm">
            <span className="font-medium">What&apos;s your first league called?</span>{" "}
            <span className="text-neutral-500">
              Any seasons and settings you already have go with it, and old links keep working. You can add more leagues next.
            </span>
          </p>
          <NameAddress base={`/${orgSlug}`} field="slug" placeholder="Tuesday Co-ed" />
          <div className="flex justify-end">
            <SubmitButton>Turn on multiple leagues</SubmitButton>
          </div>
        </ActionForm>
      )}
    </Card>
  );
}
