import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, Page } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { needsSiteAdminCode, siteAdminPhone } from "@/lib/site-admin";
import { maskEmail, maskPhone } from "@/lib/two-step";
import { CodeForm } from "./code-form";

export const metadata = { title: "Confirm it's you" };

/** Invited site admins enter a code after each login before Site admin opens. */
export default function VerifyPage() {
  return (
    <Page title="Confirm it's you">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Verify />
      </Suspense>
    </Page>
  );
}

async function Verify() {
  const user = await requireUser();
  if (!(await needsSiteAdminCode(user))) redirect("/system");
  const phone = await siteAdminPhone(user.email!);
  return (
    <Card>
      <CodeForm
        options={[{ channel: "email", label: `Email me: ${maskEmail(user.email!)}` }]}
        textHint={phone ? `Texting a code to ${maskPhone(phone)} is coming soon.` : null}
      />
    </Card>
  );
}
