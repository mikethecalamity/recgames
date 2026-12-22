import { AutoSaveForm } from "@/components/form";
import { Segmented } from "@/components/segmented";
import { Card, Switch } from "@/components/ui";
import type { PrivacyColumns } from "@/lib/privacy";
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

/** The Privacy card. With `org` it's a league's: each setting can follow the organization. */
export function PrivacySettings({
  action,
  values,
  org,
}: {
  action: (state: FormState, fd: FormData) => Promise<FormState>;
  values: PrivacyColumns;
  org?: PrivacyColumns;
}) {
  const see = values.captains_see_contact;
  const all = values.captains_see_all_contacts;
  const names = values.public_last_names;
  const followed = (label: string) => ({ value: "", label: `Organization: ${label}`, hint: "Follows the organization's setting." });
  const orgSee = SEE.find((o) => o.value === (org?.captains_see_contact ?? "both"))!.label;
  const orgWhose = WHOSE[org?.captains_see_all_contacts ? 0 : 1].label;
  return (
    <Card title="Privacy">
      <AutoSaveForm action={action} className="space-y-5">
        <Segmented
          chips={!!org}
          name="captains_see_contact"
          label="Captains see"
          defaultValue={see ?? (org ? "" : "both")}
          options={org ? [followed(orgSee), ...SEE] : SEE}
        />
        <Segmented
          chips={!!org}
          name="captains_see_all_contacts"
          label="Contact info for captains"
          defaultValue={all == null ? (org ? "" : "team") : all ? "all" : "team"}
          options={org ? [followed(orgWhose), ...WHOSE] : WHOSE}
        />
        {org ? (
          <Segmented
            name="public_last_names"
            label="Show last names on public pages"
            defaultValue={names == null ? "" : names ? "on" : "off"}
            options={[
              followed(org.public_last_names ? "On" : "Off"),
              { value: "on", label: "On", hint: "Anyone can see full names." },
              { value: "off", label: "Off", hint: NAMES_HINT },
            ]}
          />
        ) : (
          <Switch name="public_last_names" label="Show last names on public pages" hint={NAMES_HINT} defaultChecked={!!names} />
        )}
      </AutoSaveForm>
    </Card>
  );
}
