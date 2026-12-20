import { Suspense } from "react";
import { pageMeta } from "@/lib/seo";
import { Page } from "@/components/ui";
import { getUser } from "@/lib/auth";
import { TOPICS } from "@/lib/contact";
import { createClient } from "@/lib/supabase/server";
import { ContactForm } from "./contact-form";

export const metadata = { title: "Contact", ...pageMeta("/contact", "Questions, ideas or problems with RecGames? Send us a message.") };

export default function ContactPage({ searchParams }: PageProps<"/contact">) {
  return (
    <Page title="Contact us">
      <p className="-mt-2 text-neutral-600 dark:text-neutral-300">
        Found a bug, have a question, or an idea? Send it here and we&apos;ll reply by email.
      </p>
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Contact searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Contact({ searchParams }: { searchParams: PageProps<"/contact">["searchParams"] }) {
  const params = await searchParams;
  const user = await getUser();
  // Logged-in admins pick the league from a list
  let leagues: string[] = [];
  if (user) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("league_admins")
      .select("leagues(name)")
      .eq("user_id", user.id)
      .returns<{ leagues: { name: string } | null }[]>();
    leagues = (data ?? []).map((r) => r.leagues?.name ?? "").filter(Boolean);
  }
  const topic = typeof params.topic === "string" && TOPICS.some((t) => t.value === params.topic) ? params.topic : "";
  const page = typeof params.page === "string" ? params.page : "";
  return <ContactForm email={user?.email ?? ""} leagues={leagues} topic={topic} page={page} />;
}
