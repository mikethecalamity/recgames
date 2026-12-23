import { changeText } from "@/lib/games/night-change";
import type { SendBy } from "@/lib/games/scorecard-send";

export const count = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/** What a message to players looks like as a text and an email, and how many it reaches. */
export function MessagePreview({
  league,
  subject,
  message,
  link,
  by,
  to,
  reachable,
}: {
  league: string;
  subject: string;
  message: string;
  link: string | null;
  by: SendBy;
  /** Player ids it's meant for */
  to: string[];
  /** Player ids with a phone or email this season sends to */
  reachable: string[];
}) {
  const missing = to.filter((p) => !reachable.includes(p)).length;
  return (
    <>
      <div className="space-y-2">
        <p className="text-sm font-medium">What they get</p>
        {by !== "email" && <Preview kind="Text">{changeText(league, message, link)}</Preview>}
        <Preview kind={by === "text" ? "Email, for anyone without a phone" : "Email"}>
          <span className="mb-1 block font-semibold">
            {league}: {subject}
          </span>
          {message}
          {link && <span className="mt-1 block font-medium text-emerald-700 dark:text-emerald-400">See the schedule</span>}
        </Preview>
      </div>
      <p className="text-sm text-neutral-500">
        Goes to {count(to.length - missing, "person", "people")}.
        {missing > 0 && (
          <span className="text-amber-700 dark:text-amber-400"> {missing} more can&apos;t be reached: no contact info on file.</span>
        )}
      </p>
    </>
  );
}

function Preview({ kind, children }: { kind: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs text-neutral-500">{kind}</p>
      <div className="max-w-md rounded-2xl rounded-bl-sm bg-neutral-100 px-4 py-3 text-sm break-words whitespace-pre-wrap dark:bg-neutral-800">
        {children}
      </div>
    </div>
  );
}
