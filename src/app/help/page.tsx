import Link from "next/link";
import { Page } from "@/components/ui";
import { pageMeta } from "@/lib/seo";

export const metadata = { title: "Help", ...pageMeta("/help", "Guides to RecGames for people who run rec leagues.") };

/** Guides (more to come). */
export default function HelpPage() {
  return (
    <Page title="Help">
      <p className="text-neutral-600 dark:text-neutral-400">Guides to running your league on RecGames.</p>
      <Link
        href="/help/custom-pages"
        className="block rounded-xl border border-neutral-200 p-4 hover:border-emerald-500 dark:border-neutral-800"
      >
        <span className="block font-semibold">Custom pages</span>
        <span className="block text-sm text-neutral-500">
          Add rules, past champions and more to your site, with your own design, Google Sheets and Google Docs.
        </span>
      </Link>
    </Page>
  );
}
