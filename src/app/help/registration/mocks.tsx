import type { ReactNode } from "react";
import { GuideTable } from "../guide";

// Pictures of screens that don't exist yet. Made-up teams and people.

const box = "rounded-xl border border-neutral-200 p-4 dark:border-neutral-800";
const muted = "text-sm text-neutral-500";

/** The season page's button through the season */
export function States() {
  const states: { when: string; line: string; button: string; off?: boolean }[] = [
    { when: "Before it opens", line: "Sign-ups open August 1", button: "Remind me" },
    { when: "Open", line: "9 of 16 spots left · $350 until August 15", button: "Sign up" },
    { when: "Full, with a waitlist", line: "Full · 3 on the waitlist", button: "Join the waitlist" },
    { when: "Closed", line: "Sign-ups closed August 27", button: "Closed", off: true },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {states.map((s) => (
        <div key={s.when} className="space-y-1.5">
          <p className="text-xs font-semibold text-neutral-500">{s.when}</p>
          <div className={`${box} flex flex-col gap-3`}>
            <div>
              <p className="font-semibold">Fall 2027</p>
              <p className={muted}>{s.line}</p>
            </div>
            <span
              className={`rounded-lg px-4 py-2 text-center text-sm font-medium ${s.off ? "bg-neutral-200 text-neutral-500 dark:bg-neutral-800" : "bg-emerald-600 text-white"}`}
            >
              {s.button}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Receipt() {
  const rows = [
    ["Fall volleyball sign-up", "$350"],
    ["10 shirts", "$120"],
    ["Paid", "$470"],
  ];
  return (
    <div className={`${box} mx-auto max-w-sm space-y-4`}>
      <div>
        <p className="text-lg font-semibold">Net Gains is in</p>
        <p className={muted}>Fall 2027 · Advanced · starts September 7</p>
      </div>
      <dl className="space-y-1 text-sm tabular-nums">
        {rows.map(([label, amount], i) => (
          <div
            key={label}
            className={`flex justify-between ${i === rows.length - 1 ? "border-t border-neutral-200 pt-2 font-semibold dark:border-neutral-800" : ""}`}
          >
            <dt>{label}</dt>
            <dd>{amount}</dd>
          </div>
        ))}
      </dl>
      <p className={muted}>We&apos;ll email Robin when the schedule is out.</p>
    </div>
  );
}

const Tag = ({ tone, children }: { tone: "good" | "look" | "plain"; children: ReactNode }) => (
  <span
    className={`font-medium whitespace-nowrap ${tone === "good" ? "text-emerald-700 dark:text-emerald-400" : tone === "look" ? "text-amber-700 dark:text-amber-400" : "text-neutral-500"}`}
  >
    {children}
  </span>
);

export function Signups() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3">
        {[
          ["7 of 16", "teams in"],
          ["$2,820", "paid"],
          ["$250", "still owed"],
        ].map(([n, what]) => (
          <div key={what} className={box}>
            <p className="text-lg font-semibold tabular-nums sm:text-xl">{n}</p>
            <p className={muted}>{what}</p>
          </div>
        ))}
      </div>
      <GuideTable
        head={["Team", "Captain", "Division", "Payment"]}
        rows={[
          [
            "Net Gains",
            "Robin Vale",
            "Advanced",
            <Tag key="a" tone="good">
              Paid $470
            </Tag>,
          ],
          [
            "Sand Witches",
            "Casey Brooks",
            "Beginner",
            <Tag key="b" tone="look">
              Owes $250
            </Tag>,
          ],
          [
            "Block Party",
            "Jamie Rivera",
            "Advanced",
            <Tag key="c" tone="good">
              Paid $350
            </Tag>,
          ],
          [
            "Dig Deep",
            "Alex Kim",
            "Beginner",
            <Tag key="d" tone="plain">
              Waitlist
            </Tag>,
          ],
        ]}
      />
    </div>
  );
}
