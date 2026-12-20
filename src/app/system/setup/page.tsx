import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field, Input, Page } from "@/components/ui";
import { accountName } from "@/lib/account-name";
import { requireUser } from "@/lib/auth";
import { pendingSiteAdminSetup } from "@/lib/site-admin";
import { saveSiteAdminSetup } from "./actions";

export const metadata = { title: "Site admin setup" };

/** Invited site admins give their name and phone number before they get site admin powers. */
export default function SiteAdminSetupPage() {
  return (
    <Page title="Site admin setup">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Setup />
      </Suspense>
    </Page>
  );
}

async function Setup() {
  const user = await requireUser();
  if (!(await pendingSiteAdminSetup(user))) redirect("/system");
  const name = accountName(user);
  return (
    <Card>
      <p className="text-sm text-neutral-500">
        You&apos;ve been made a site admin, so you can open every league on RecGames. Add your name and phone number to continue. Your login
        lasts 24 hours, then you log in again.
      </p>
      <ActionForm action={saveSiteAdminSetup}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">
            <Input name="first_name" autoComplete="given-name" required maxLength={60} defaultValue={name?.first ?? ""} />
          </Field>
          <Field label="Last name">
            <Input name="last_name" autoComplete="family-name" required maxLength={60} defaultValue={name?.last ?? ""} />
          </Field>
        </div>
        <Field label="Mobile phone" hint="US number. Used to confirm it's you when you log in.">
          <Input name="phone" type="tel" inputMode="tel" autoComplete="tel" required />
        </Field>
        <div className="flex justify-end">
          <SubmitButton>Continue</SubmitButton>
        </div>
      </ActionForm>
    </Card>
  );
}
