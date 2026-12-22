import type { Metadata } from "next";
import { Suspense } from "react";
import { saveOrgPrivacy, saveOrgSettings } from "@/app/org-actions";
import { AutoSaveForm } from "@/components/form";
import { PrivacySettings } from "@/components/privacy-settings";
import { Segmented } from "@/components/segmented";
import { Card, Field, Input, Page, Switch } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadLeagueBySlugs, loadOrg } from "@/lib/org-load";
import type { ContactRule, CustomField } from "@/lib/types";
import { LogoCard, SponsorsCard } from "../brand/cards";
import { FieldsEditor } from "./fields-editor";
import { LeagueSettings } from "../leagues/[league]/settings/league-settings";
import { textsBlocked } from "@/lib/scorecards";

export const metadata: Metadata = { title: "Settings" };

const CONTACT_OPTIONS: { value: ContactRule; label: string; hint: string }[] = [
  { value: "phone", label: "Phone", hint: "Players need a phone number, so they can get texts." },
  { value: "email", label: "Email", hint: "Players need an email." },
  { value: "both", label: "Both", hint: "Players need a phone number and an email." },
];

const SORT_OPTIONS = [
  { value: "first", label: "First name", hint: "The Players page lists people by first name." },
  { value: "last", label: "Last name", hint: "The Players page lists people by last name." },
];

export default function OrgSettingsPage({ params }: PageProps<"/[org]/admin/settings">) {
  return (
    <Suspense fallback={<Page title="Settings">Loading…</Page>}>
      <OrgSettings params={params} />
    </Suspense>
  );
}

async function OrgSettings({ params }: { params: PageProps<"/[org]/admin/settings">["params"] }) {
  const { org: slug } = await params;
  const { org: found } = await loadOrg(slug);
  const { org, supabase } = await requireOrgAdmin(found.id);
  const { data: fields } = await supabase
    .from("custom_fields")
    .select("*")
    .eq("org_id", org.id)
    .order("sort_order")
    .returns<CustomField[]>();
  // With one league its settings sit here too
  const main = org.multiple_leagues ? null : (await loadLeagueBySlugs(org.slug)).league;

  return (
    <Page title="Settings" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      {main && (
        <p className="text-sm text-neutral-500">
          These are the league&apos;s defaults. Each new season starts with them and can change them for that season.
        </p>
      )}
      <LogoCard level="org" id={org.id} logoPath={org.logo_path ?? null} />
      {main && <LeagueSettings league={main} textsOff={await textsBlocked(org.contact_rule)} />}
      <AutoSaveForm action={saveOrgSettings.bind(null, org.id)} className="space-y-6">
        <Card title="Organization">
          <Field label="Organization name">
            <Input name="name" defaultValue={org.name} required />
          </Field>
          <Switch
            name="multiple_leagues"
            label="Multiple leagues"
            hint="Run more than one league, each with its own seasons. Turn off to keep a single league."
            defaultChecked={org.multiple_leagues}
          />
          <Segmented name="contact_rule" label="Player contact info" defaultValue={org.contact_rule} options={CONTACT_OPTIONS} />
          <Segmented name="name_sort" label="Default sort" defaultValue={org.name_sort ?? "first"} options={SORT_OPTIONS} />
        </Card>
      </AutoSaveForm>
      <PrivacySettings action={saveOrgPrivacy.bind(null, org.id)} values={org} />
      <Card title="Player info fields">
        <p className="text-sm text-neutral-500">Extra info for every player, shown on their card and usable as filters.</p>
        <FieldsEditor orgId={org.id} initial={fields ?? []} />
      </Card>
      <SponsorsCard orgId={org.id} leagueId={null} />
    </Page>
  );
}
