import { Card } from "@/components/ui";
import { shortNight } from "@/lib/games/scorecard-send";
import { MAYBE_SENT } from "@/lib/send-result";
import type { createClient } from "@/lib/supabase/server";

interface Row {
  id: string;
  kind: "team" | "ref" | "remind_team" | "remind_ref";
  plays_on: string;
  status: "sending" | "sent" | "failed" | "unknown";
  channel: "text" | "email" | null;
  attempts: number;
  error: string | null;
  claimed_at: string;
  sent_at: string | null;
  players: { first_name: string; last_name: string } | null;
}

/** Who was sent a scorecard, how and when, and what failed. Never a link or token. */
export async function SendLog({
  supabase,
  eventId,
  timeZone,
}: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  eventId: string;
  timeZone: string;
}) {
  const { data, error } = await supabase
    .from("scorecard_sends")
    .select("id, kind, plays_on, status, channel, attempts, error, claimed_at, sent_at, players(first_name, last_name)")
    .eq("event_id", eventId)
    .order("claimed_at", { ascending: false })
    .limit(200);
  // PGRST205: the table hasn't landed yet
  if (error && error.code !== "PGRST205") throw new Error(`Couldn't load scorecards: ${error.message}`);
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length) return null;
  const by = (r: Row) => (r.channel ? ` by ${r.channel}` : "");
  const failed = rows.filter((r) => r.status === "failed").length;
  const when = (at: string) =>
    new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone });
  return (
    <Card title="Scorecards sent">
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          Latest {rows.length}
          {failed > 0 && <span className="text-red-600 dark:text-red-400"> · {failed} failed</span>}
        </summary>
        <ul className="mt-2 divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
          {rows.map((r) => (
            <li key={r.id} className="py-2">
              <p className="break-words font-medium">
                {r.players ? `${r.players.first_name} ${r.players.last_name}`.trim() : "Player"}
                <span className="font-normal text-neutral-500">
                  {r.kind.endsWith("ref") ? " · Ref" : ""}
                  {r.kind.startsWith("remind") ? " · Reminder" : ""} · for {shortNight(r.plays_on)}
                </span>
              </p>
              {r.status === "sent" ? (
                <p className="text-neutral-500">
                  {r.channel === "text" ? "Texted" : "Emailed"} {when(r.sent_at ?? r.claimed_at)}
                </p>
              ) : r.status === "failed" ? (
                <p className="text-red-600 dark:text-red-400">
                  Not sent{by(r)} ({when(r.claimed_at)}
                  {r.attempts > 0 && `, ${r.attempts} ${r.attempts === 1 ? "try" : "tries"}`}): {r.error ?? "waiting to try again"}
                </p>
              ) : (
                // No clear answer, or the run stopped mid-send: it isn't sent again
                <p className="text-amber-700 dark:text-amber-400">
                  {MAYBE_SENT}
                  {by(r)} ({when(r.claimed_at)})
                </p>
              )}
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}
