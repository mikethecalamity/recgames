"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { AutoSaveForm } from "@/components/form";
import { Segmented } from "@/components/segmented";
import { Card, Switch } from "@/components/ui";
import { effectivePrivacy, type PrivacyColumns } from "@/lib/privacy";
import type { FormState } from "@/lib/types";

const SEE = [
  { value: "phone", label: "Phone #", hint: "Captains see phone numbers, not emails." },
  { value: "email", label: "Email", hint: "Captains see emails, not phone numbers." },
  { value: "both", label: "Both", hint: "Captains see phone numbers and emails." },
];
const WHOSE = [
  {
    value: "all",
    label: "All players",
    hint: "Captains can see contact info for everyone in the season on their score link, as soon as they're on a roster.",
  },
  {
    value: "team",
    label: "Their team only",
    hint: "Captains see contact info for their own team and the other captains, as soon as they're on a roster.",
  },
];
const NAMES_HINT = "Off shows first names and last initials (Bob R.) to anyone who isn't a league admin or captain.";

/** The Privacy card. With `org` it's a league's: it follows the organization until it's changed, like a season's settings follow the league. */
export function PrivacySettings({
  action,
  values,
  org,
}: {
  action: (state: FormState, fd: FormData) => Promise<FormState>;
  values: PrivacyColumns;
  org?: PrivacyColumns;
}) {
  const [own, setOwn] = useState(
    !org || [values.captains_see_contact, values.captains_see_all_contacts, values.public_last_names].some((v) => v != null),
  );
  // A league's own card starts from what it has now
  const now = effectivePrivacy(org ? { ...org, multiple_leagues: true } : values, values);
  const see = SEE.find((o) => o.value === now.captainsSee)!;
  const whose = WHOSE[now.seeAll ? 0 : 1];
  const link = "text-sm font-medium text-emerald-700 hover:underline dark:text-emerald-400";
  // Either way the form saves right after (without the fields, the league follows the organization)
  const change = (e: { currentTarget: HTMLElement }, next: boolean) => {
    const form = e.currentTarget.closest("form");
    flushSync(() => setOwn(next));
    form?.requestSubmit();
  };
  return (
    <Card title="Privacy">
      <AutoSaveForm action={action} className="space-y-5">
        {own ? (
          <>
            {org && <input type="hidden" name="own" value="1" />}
            <Segmented name="captains_see_contact" label="Captains see" defaultValue={see.value} options={SEE} />
            <Segmented name="captains_see_all_contacts" label="Contact info for captains" defaultValue={whose.value} options={WHOSE} />
            <Switch
              name="public_last_names"
              label="Show last names on public pages"
              hint={NAMES_HINT}
              defaultChecked={now.publicLastNames}
            />
            {org && (
              <button type="button" className={link} onClick={(e) => change(e, false)}>
                Same as the organization
              </button>
            )}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-sm">
              <span className="font-medium">Same as the organization</span>
              <span className="text-neutral-500">
                {" · "}Captains see {{ phone: "phone numbers", email: "emails", both: "phone numbers and emails" }[now.captainsSee]} (
                {whose.label.toLowerCase()}), last names {now.publicLastNames ? "shown" : "hidden"} on public pages
              </span>
            </p>
            <button type="button" className={link} onClick={(e) => change(e, true)}>
              Change for this league
            </button>
          </div>
        )}
      </AutoSaveForm>
    </Card>
  );
}
