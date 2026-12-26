import type { ReactNode } from "react";
import { GuideTable } from "../guide";

// Pictures of screens that don't exist yet. Made-up teams and people.

const box = "rounded-xl border border-neutral-200 p-4 dark:border-neutral-800";
const muted = "text-sm text-neutral-500";

/** The season page's button through the season */
export function States() {
  const states: { when: string; line: string; button: string; off?: boolean }[] = [
    { when: "Before it opens", line: "Team sign-ups open August 1 at noon", button: "Remind me" },
    { when: "Open", line: "9 of 16 spots left · $350 until August 15", button: "Sign up a team" },
    { when: "Full", line: "16 of 16 teams · 3 on the waitlist", button: "Join the waitlist" },
    { when: "You approve teams", line: "24 teams asked · answers by December 14", button: "Ask for a spot" },
    { when: "Closed", line: "Team sign-ups closed August 27", button: "Closed", off: true },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {states.map((s) => (
        <div key={s.when} className="space-y-1.5">
          <p className="text-xs font-semibold text-neutral-500">{s.when}</p>
          <div className={`${box} flex flex-col gap-3`}>
            <div>
              <p className="font-semibold">Tuesday volleyball</p>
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

const Mark = ({ on }: { on: boolean }) => (
  <span
    aria-label={on ? "Ticked" : "Not ticked"}
    role="img"
    className={`flex size-5 items-center justify-center rounded border text-xs ${on ? "border-emerald-600 bg-emerald-600 text-white" : "border-neutral-400 dark:border-neutral-600"}`}
  >
    {on && "✓"}
  </span>
);

/** The organization's saved forms */
export function Templates() {
  const saved = [
    ["Fall and spring teams", "$350, early price · 7 questions"],
    ["Winter hoops", "Approved manually · $400 · 5 questions"],
    ["Simple team sign-up", "Ready-made · name, captain and rules"],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">Registration templates</p>
        <span className="text-sm font-medium text-emerald-700 dark:text-emerald-400">+ Add a template</span>
      </div>
      <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
        {saved.map(([name, about]) => (
          <li key={name} className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="font-medium">{name}</p>
              <p className={muted}>{about}</p>
            </div>
            <span className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium dark:border-neutral-700">Use</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What each player signs, from the captain's link */
export function Sign() {
  const field = "rounded-lg border border-neutral-300 px-3 py-2 dark:border-neutral-700";
  return (
    <div className={`${box} mx-auto max-w-sm space-y-4 text-sm`}>
      <div>
        <p className="text-lg font-semibold">Sign your waiver</p>
        <p className={muted}>Net Gains · Tuesday volleyball</p>
      </div>
      <p className="rounded-lg bg-neutral-100 p-3 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400">
        Your organization&apos;s waiver goes here, word for word.
      </p>
      <div className="space-y-1">
        <p className="font-medium">Birth date</p>
        <p className={field}>March 4, 1994</p>
      </div>
      <p className="flex items-center gap-2">
        <Mark on /> I&apos;ve read this and I agree
      </p>
      <div className="space-y-1">
        <p className="font-medium">Type your full name</p>
        <p className={field}>Morgan Lee</p>
      </div>
      <span className="block rounded-lg bg-emerald-600 px-4 py-2 text-center font-medium text-white">Sign</span>
    </div>
  );
}

/** Who on a team has signed */
export function Waivers() {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">Net Gains: 7 of 9 signed</p>
        <span className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium dark:border-neutral-700">Remind 2 players</span>
      </div>
      <GuideTable
        head={["Player", "Waiver"]}
        rows={[
          [
            "Robin Vale",
            <Tag key="a" tone="good">
              Signed August 2
            </Tag>,
          ],
          [
            "Morgan Lee",
            <Tag key="b" tone="good">
              Signed August 3
            </Tag>,
          ],
          [
            "Taylor Reed",
            <Tag key="c" tone="look">
              Not signed
            </Tag>,
          ],
        ]}
      />
      <p className={muted}>And 6 more</p>
    </div>
  );
}

/** The form's page until it opens */
export function Countdown() {
  return (
    <div className={`${box} mx-auto max-w-sm space-y-4 text-center`}>
      <div>
        <p className="text-lg font-semibold">Tuesday volleyball</p>
        <p className={muted}>Team sign-ups open August 1 at noon Eastern</p>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {[
          ["2", "days"],
          ["4", "hours"],
          ["31", "min"],
          ["08", "sec"],
        ].map(([n, unit]) => (
          <div key={unit} className="rounded-lg bg-neutral-100 py-2 dark:bg-neutral-900">
            <p className="text-xl font-semibold tabular-nums">{n}</p>
            <p className="text-xs text-neutral-500">{unit}</p>
          </div>
        ))}
      </div>
      <span className="block rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white">Log in and get ready</span>
      <p className={muted}>This page opens by itself. No need to refresh.</p>
    </div>
  );
}

/** What a captain sees when they log in */
export function Account() {
  const teams: { name: string; league: string; status: ReactNode; roster: string; button: string; main?: boolean }[] = [
    {
      name: "Net Gains",
      league: "Tuesday volleyball · Fall 2027",
      status: <Tag tone="good">In and paid</Tag>,
      roster: "9 of 14 players",
      button: "Edit roster",
    },
    {
      name: "Net Gains",
      league: "Winter hoops · Winter 2028",
      status: <Tag tone="look">You got a spot. $400 due December 17</Tag>,
      roster: "No players yet",
      button: "Pay $400",
      main: true,
    },
    {
      name: "Robin's Nest",
      league: "Sunday hoops · Fall 2027",
      status: <Tag tone="plain">Waitlist, 3rd in line</Tag>,
      roster: "6 of 10 players",
      button: "Leave the waitlist",
    },
  ];
  return (
    <div className="mx-auto max-w-md space-y-3">
      <div>
        <p className="text-lg font-semibold">Your teams</p>
        <p className={muted}>Robin Vale</p>
      </div>
      {teams.map((t) => (
        <div key={t.league} className={`${box} space-y-3`}>
          <div className="text-sm">
            <p className="text-base font-semibold">{t.name}</p>
            <p className="text-neutral-500">{t.league}</p>
            <p className="mt-1">{t.status}</p>
            <p className="text-neutral-500">{t.roster}</p>
          </div>
          <span
            className={`inline-block rounded-lg px-4 py-2 text-sm font-medium ${t.main ? "bg-emerald-600 text-white" : "border border-neutral-300 dark:border-neutral-700"}`}
          >
            {t.button}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Everyone who asked for a spot, with the ones to approve ticked */
export function Approve() {
  const teams: [boolean, string, string, string, string][] = [
    [true, "Net Gains", "Robin Vale", "Yes", "Dec 1"],
    [true, "Block Party", "Jamie Rivera", "Yes", "Dec 2"],
    [false, "Dig Deep", "Alex Kim", "No", "Dec 2"],
    [true, "Sand Witches", "Casey Brooks", "No", "Dec 4"],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-semibold">Winter hoops: 24 teams waiting</p>
          <p className={muted}>5 of 8 spots still open</p>
        </div>
        <span className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white">Approve 3 teams</span>
      </div>
      <GuideTable
        head={["", "Team", "Captain", "Played last winter?", "Asked"]}
        rows={teams.map(([on, ...rest]) => [<Mark key="on" on={on} />, ...rest])}
      />
    </div>
  );
}

/** What an approved team's captain gets */
export function Request() {
  return (
    <div className={`${box} mx-auto max-w-sm space-y-4`}>
      <div className="space-y-1">
        <p className="text-lg font-semibold">You&apos;re in, Net Gains</p>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Hi Robin, there&apos;s a spot for your team in Winter hoops. Pay by December 17 to keep it.
        </p>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-xl font-semibold tabular-nums">$400</span>
        <span className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white">Pay now</span>
      </div>
      <p className={muted}>Can&apos;t play after all? Give up the spot</p>
    </div>
  );
}

/** Who may sign up before everyone else */
export function Early() {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-semibold">Early sign-up: 12 teams invited</p>
          <p className={muted}>Starts July 25 · holding 12 of 16 spots until August 1</p>
        </div>
        <span className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium dark:border-neutral-700">
          Add last season&apos;s captains
        </span>
      </div>
      <GuideTable
        head={["Email", "Team", "Link"]}
        rows={[
          [
            "robin@example.com",
            "Net Gains",
            <Tag key="a" tone="good">
              Signed up
            </Tag>,
          ],
          [
            "casey@example.com",
            "Sand Witches",
            <Tag key="b" tone="look">
              Opened
            </Tag>,
          ],
          [
            "alex@example.com",
            "New team",
            <Tag key="c" tone="plain">
              Sent July 25
            </Tag>,
          ],
        ]}
      />
    </div>
  );
}

export function Receipt() {
  const rows = [
    ["Tuesday volleyball", "$350"],
    ["Team shirts: 10 shirts", "$120"],
    ["Paid", "$470"],
  ];
  return (
    <div className={`${box} mx-auto max-w-sm space-y-4`}>
      <div>
        <p className="text-lg font-semibold">Net Gains is in Fall 2027</p>
        <p className={muted}>Tuesday volleyball · Advanced · starts September 7</p>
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
          ["16 of 16", "teams in"],
          ["$5,610", "paid"],
          ["$350", "still owed"],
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
              Owes $350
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
