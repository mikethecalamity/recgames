import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { canCreateOrganization } from "@/lib/league-creators";
import { NewOrganization } from "./new-organization";

export const metadata = { title: "New organization" };

export default function NewOrganizationPage() {
  return (
    <Page title="New organization" back={{ href: "/admin", label: "Your organizations" }}>
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Gate />
      </Suspense>
    </Page>
  );
}

async function Gate() {
  const user = await requireUser();
  if (!(await canCreateOrganization(user))) redirect("/request-access"); // invite-only during the beta
  return <NewOrganization />;
}
