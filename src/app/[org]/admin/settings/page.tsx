import type { Metadata } from "next";
import { Suspense } from "react";
import { saveOrgPrivacy, saveOrgSettings } from "@/app/org-actions";
import { AutoSaveForm } from "@/components/form";
import { PrivacySettings } from "@/components/privacy-settings";
import { Segmented } from "@/components/segmented";
import { Card, Field, Input, Page } from "@/components/ui";
import { requireOrgAdmin } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";
import { SOCIALS } from "@/lib/socials";
import type { ContactRule, CustomField } from "@/lib/types";
import { LogoCard, SponsorsCard } from "../brand/cards";
import { FieldsEditor } from "./fields-editor";
import { MultipleLeagues } from "./multiple-leagues";
import { OrgAddress } from "./org-address";

export const metadata: Metadata = { title: "Organization settings" };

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
    <Suspense fallback={<Page title="Organization settings">Loading…</Page>}>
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

  const { data: request } = await supabase.from("address_requests").select("slug").eq("org_id", org.id).maybeSingle<{ slug: string }>();

  return (
    <Page title="Organization settings" back={{ href: `/${org.slug}/admin`, label: org.name }}>
      <LogoCard level="org" id={org.id} logoPath={org.logo_path ?? null} />
      <AutoSaveForm action={saveOrgSettings.bind(null, org.id)} className="space-y-6">
        <Card title="Organization">
          <Field label="Organization name">
            <Input name="name" defaultValue={org.name} required />
          </Field>
          <OrgAddress orgId={org.id} slug={org.slug} requested={request?.slug ?? null} />
          <Segmented name="contact_rule" label="Player contact info" defaultValue={org.contact_rule} options={CONTACT_OPTIONS} />
          <Segmented name="name_sort" label="Default sort" defaultValue={org.name_sort ?? "first"} options={SORT_OPTIONS} />
        </Card>
        <Card title="Social media">
          <p className="text-sm text-neutral-500">Their logos show at the bottom of your public pages and open your page there.</p>
          {SOCIALS.map((s) => (
            <Field key={s.key} label={s.label}>
              <Input
                name={s.key}
                defaultValue={org[s.key] ?? ""}
                placeholder="Handle or link"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          ))}
        </Card>
      </AutoSaveForm>
      <MultipleLeagues orgId={org.id} orgSlug={org.slug} on={org.multiple_leagues} />
      <PrivacySettings action={saveOrgPrivacy.bind(null, org.id)} values={org} />
      <Card title="Player info fields">
        <p className="text-sm text-neutral-500">Extra info for every player, shown on their card and usable as filters.</p>
        <FieldsEditor orgId={org.id} initial={fields ?? []} />
      </Card>
      <SponsorsCard orgId={org.id} />
    </Page>
  );
}
