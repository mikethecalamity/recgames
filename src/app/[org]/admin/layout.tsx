import Link from "next/link";
import { Suspense } from "react";
import { UndoLaterProvider } from "@/components/undo-later";
import { requireNamedUser, requireOrgStaff } from "@/lib/auth";
import { loadOrg } from "@/lib/org-load";

/** Organization admin pages; site admins see a banner while they're in someone else's organization. */
export default function OrgAdminLayout({ children, params }: LayoutProps<"/[org]/admin">) {
  return (
    <>
      <Suspense fallback={null}>
        <NameGate />
      </Suspense>
      <Suspense fallback={null}>
        <SiteAdminBanner params={params} />
      </Suspense>
      <UndoLaterProvider>{children}</UndoLaterProvider>
    </>
  );
}

/** No first and last name on their login yet: off to Account to add it. */
async function NameGate() {
  await requireNamedUser();
  return null;
}

async function SiteAdminBanner({ params }: { params: LayoutProps<"/[org]/admin">["params"] }) {
  const { org: slug } = await params;
  const { org } = await loadOrg(slug);
  const { siteAdmin } = await requireOrgStaff(org.id);
  if (!siteAdmin) return null;
  return (
    <div className="bg-violet-600 px-4 py-2 text-center text-sm text-white">
      Viewing <span className="font-semibold">{org.name}</span> as site admin. Changes you make here are logged.{" "}
      <Link href="/system" className="font-medium underline">
        Back to Site admin
      </Link>
    </div>
  );
}
