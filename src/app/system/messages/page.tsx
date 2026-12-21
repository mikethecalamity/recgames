import Link from "next/link";
import { Suspense } from "react";
import { TOPICS } from "@/lib/contact";
import { requireSiteAdmin } from "@/lib/site-admin";
import { createAdminClient } from "@/lib/supabase/server";
import { MessageActions } from "./message-actions";

export const metadata = { title: "Site admin - Messages" };

type Message = {
  id: string;
  created_at: string;
  topic: string;
  name: string | null;
  email: string;
  league: string | null;
  page: string | null;
  message: string;
  status: "open" | "resolved";
  resolved_at: string | null;
  resolved_by: string | null;
};

export default function MessagesPage({ searchParams }: PageProps<"/system/messages">) {
  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8">
      <Link href="/system" className="text-sm text-neutral-500 hover:underline">
        ← Site admin
      </Link>
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Messages searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Messages({ searchParams }: { searchParams: PageProps<"/system/messages">["searchParams"] }) {
  await requireSiteAdmin();
  const { show } = await searchParams;
  const resolved = show === "resolved";
  const db = createAdminClient();
  const [{ data: messages }, { count: openCount }] = await Promise.all([
    db
      .from("contact_messages")
      .select("*")
      .eq("status", resolved ? "resolved" : "open")
      .order("created_at", { ascending: !resolved })
      .limit(200)
      .returns<Message[]>(),
    db.from("contact_messages").select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);
  const label = new Map<string, string>(TOPICS.map((t) => [t.value, t.label]));
  const when = (iso: string) =>
    new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <>
      <h1 className="text-2xl font-bold">Messages</h1>
      {process.env.NODE_ENV === "production" && !process.env.SITE_URL?.trim() && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          SITE_URL isn&apos;t set up, so nothing is emailed or texted: new messages only show here.
        </p>
      )}
      <nav className="flex gap-1 rounded-lg bg-neutral-100 p-1 text-sm dark:bg-neutral-900" aria-label="Filter">
        <Link
          href="/system/messages"
          className={`flex items-center gap-2 rounded-md px-3 py-1.5 ${!resolved ? "bg-white font-medium shadow-sm dark:bg-neutral-800" : "text-neutral-500"}`}
        >
          Open
          {(openCount ?? 0) > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">
              {openCount}
            </span>
          )}
        </Link>
        <Link
          href="/system/messages?show=resolved"
          className={`rounded-md px-3 py-1.5 ${resolved ? "bg-white font-medium shadow-sm dark:bg-neutral-800" : "text-neutral-500"}`}
        >
          Resolved
        </Link>
      </nav>
      {messages?.length ? (
        <ul className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} id={m.id} className="scroll-mt-4 space-y-2 rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-semibold">{label.get(m.topic) ?? m.topic}</p>
                <p className="text-xs text-neutral-500">{when(m.created_at)}</p>
              </div>
              <p className="text-sm text-neutral-600 dark:text-neutral-300">
                {m.name ? `${m.name} · ` : ""}
                <a href={`mailto:${m.email}`} className="text-emerald-700 hover:underline dark:text-emerald-400">
                  {m.email}
                </a>
                {m.league && ` · League: ${m.league}`}
              </p>
              {m.page && <p className="text-xs text-neutral-500">Where: {m.page}</p>}
              <p className="whitespace-pre-wrap text-sm">{m.message}</p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-2 dark:border-neutral-800">
                <span className="text-xs text-neutral-500">
                  {m.status === "resolved" &&
                    m.resolved_at &&
                    `Resolved ${when(m.resolved_at)}${m.resolved_by ? ` by ${m.resolved_by}` : ""}`}
                </span>
                <MessageActions
                  id={m.id}
                  access={m.topic === "access"}
                  resolved={m.status === "resolved"}
                  replyHref={`mailto:${m.email}?subject=${encodeURIComponent(`Re: ${label.get(m.topic) ?? "Your message"} (RecGames)`)}&body=${encodeURIComponent(
                    `\n\n---\nOn ${when(m.created_at)} you wrote:\n${m.message}`,
                  )}`}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-neutral-500">{resolved ? "No resolved messages yet." : "No open messages. 🎉"}</p>
      )}
    </>
  );
}
