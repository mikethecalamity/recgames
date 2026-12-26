import type { Block } from "./custom-pages-guide";
import { QUESTION_TYPES, type OpenLeague } from "./form-text";

// The registration forms guide, once: /help/registration shows it, and "Copy Markdown for AI" gives it to an agent with more detail.
// Coming soon: nothing here works yet, so it's all in the future (Mike, Dec 26). Every example is made up, and its form is made from its text.

export type RegistrationBlock =
  | Exclude<Block, { code: string }>
  /** A form's text, and the form it makes. `leagues`: the ones open. Then only the screen shows, as its first page isn't in the text */
  | { form: string; leagues?: OpenLeague[] }
  /** A picture of a screen, drawn by the page; `says` is for the AI's copy, which can't show it */
  | {
      mock: "states" | "signups" | "receipt" | "approve" | "request" | "early" | "account" | "countdown" | "templates" | "sign" | "waivers";
      says: string;
    };
export type RegistrationSection = { id: string; title: string; blocks: RegistrationBlock[] };

export const INTRO =
  "Teams will sign up and pay on your own RecGames site. You'll write the form as plain text, or have an AI write it, and RecGames will turn it into a real form. Teams that get in will go straight into your season.";

const TEAM = `# Fall volleyball: team sign-up
Tuesday nights at Riverside Park, September 7 to November 23.

Opens: August 1, 2027 at noon
Closes: August 27, 2027
Price: $350 until August 15, then $400

## Your team
? Team name* [team name]
? Division* [pick one]
- Beginner
- Advanced
? Team shirts [pick one]
- No thanks
- 10 shirts +$120
? Shirt color [text]
> We'll send you a picture before we print them
Only if: Team shirts is 10 shirts

## Captain
? Captain* [captain]

## Rules
? My team has read the house rules* [checkbox]`;

const LEAGUES = `# Sign up your team

? Team name* [team name]
? Captain* [captain]`;

const MANUAL = `# Winter hoops: ask for a spot
We have more teams than courts, so we pick once everyone has signed up. You only pay if you get in.

Closes: December 10, 2027
Approve: manual
Price: $400
Pay within: 3 days

## Your team
? Team name* [team name]
? Did you play last winter?* [yes or no]
? Your team's name last winter [text]
Only if: Did you play last winter? is Yes
? Captain* [captain]
? Anything we should know? [long text]`;

const ROSTER = `# Spring softball: your team

Price: $45 per player
Deposit: $100

## Your team
? Team name* [team name]
? Captain* [captain]

## Your roster
? Players* [roster 8 to 14]
> Just names for now. You can change them until the season starts
? How good is your team?* [pick one]
- Here for fun
- Somewhere in the middle
- Here to win
? Returning team? [pick one]
- No
- Yes -$50
? Extras [pick any]
- Rent a bat bag +$30
- Extra practice night +$75`;

const PAGES = `# Fall volleyball: team sign-up

Pages: one per section
Price: $350

## Welcome
? Have you been a captain here before?* [yes or no]

## Welcome back
Only if: Have you been a captain here before? is Yes
? Same team as last season?* [yes or no]
? Keep your Tuesday spot? [yes or no]

## New here
Only if: Have you been a captain here before? is No
? How did you hear about us? [text]
? How good is your team?* [pick one]
- Here for fun
- Here to win

## Your team
? Team name* [team name]
? Captain* [captain]`;

const EVERYTHING = `# Every kind of question

## Your team
? Team name [team name]
? Team color [team color]
? Captain [captain]

## Words and numbers
? One line [text]
? A few sentences [long text]
? Email [email]
? Phone [phone]
? Number [number]
? Day [date]

## Choices
? Yes or no? [yes or no]
? Pick one [pick one]
- First
- Second
? Pick any [pick any]
- First
- Second
? From a menu [dropdown]
- Monday
- Tuesday
- Wednesday
? I agree [checkbox]

## Papers
? Proof of insurance [file]
? Sign here [signature]

## Players
? Just names [roster 6 to 12]
? With contact info [players 6 to 12]`;

export const SECTIONS: RegistrationSection[] = [
  {
    id: "how",
    title: "How it will work",
    blocks: [
      {
        steps: [
          "On your season's dashboard, open **Registration** and start from one of your organization's templates, or from a blank form.",
          "Write or paste your form's text. A preview beside it shows the real form as you type.",
          "Set when it opens and the price. The most teams comes from your league's settings.",
          "Connect your organization's own Stripe account, if you charge. You do this once.",
          "Share your organization's sign-up link. The season shows up there with the time it opens, and opens by itself.",
          "Captains make an account and sign up their team. Each team that gets in lands in the season, ready for the schedule.",
        ],
      },
      "Don't need it? You can turn registration off for one league, or for your whole organization, and it disappears from your dashboards and public pages. You add teams yourself, like today.",
      "A sign-up is always for a team. The captain fills it in, and adds players if you ask for them.",
    ],
  },
  {
    id: "where",
    title: "Where everything lives",
    blocks: [
      {
        head: ["Place", "What's there"],
        rows: [
          [
            "**Registration**, on a season's dashboard",
            "That season's form, when it opens, its price, who signed up, the waitlist and early sign-up links",
          ],
          ["**Registration templates**, on your organization's dashboard", "Forms to start from, for any league and season"],
          [
            "Your sign-up link, like `recgames.app/sandbar/register`",
            "One link for your whole organization. It shows what's open now, and what opens next",
          ],
          ["**Your teams**, in a captain's account", "Where each of their teams stands, what they owe, and their rosters"],
        ],
      },
    ],
  },
  {
    id: "example",
    title: "A whole form, start to finish",
    blocks: [
      "First, all you'd write. Then the form it makes. **Try it:** choose 10 shirts. The total goes up, and **Shirt color** appears, because of its `Only if` line.",
      { form: TEAM },
    ],
  },
  {
    id: "leagues",
    title: "One link for every league",
    blocks: [
      "Your organization has one sign-up link, and it never changes. When more than one league is open, it starts by asking which one. **There's nothing to write for this:** the names, prices and spots left come from your leagues. Picking one opens that season's form. **Try it:** pick a league with spots, then change to the full one.",
      {
        form: LEAGUES,
        leagues: [
          { name: "Tuesday volleyball", left: 9, price: 350 },
          { name: "Thursday volleyball", left: 2, price: 350 },
          { name: "Sunday hoops", left: 0, price: 400 },
        ],
      },
      "With only one league open, teams go straight to the form. An early sign-up link does too, right at the league it's for. Each season also has a link of its own, if you want to share just that one.",
    ],
  },
  {
    id: "templates",
    title: "Templates",
    blocks: [
      "Your organization will keep its forms as templates, so next season starts from the last one. On a season's dashboard, pick a template, set the dates, and open it.",
      {
        mock: "templates",
        says: "The organization's registration templates, each with what's in it, a Use button, and an Add a template button.",
      },
      {
        list: [
          "**Save as template** keeps any form: its questions, choices, prices, waiver, and how teams get in.",
          "Dates, early sign-up emails and sign-ups never go into a template.",
          "Changing a template doesn't change forms you already opened.",
          "A few ready-made ones come with it: a simple team sign-up, one with rosters, and one where you approve teams.",
          "All of your organization's admins can use them, in any of its leagues.",
        ],
      },
    ],
  },
  {
    id: "opening",
    title: "Open at an exact time",
    blocks: [
      "Write the day and the time, like `Opens: August 1, 2027 at noon`. You can share the link weeks before. Until then it'll show a countdown, and at noon the form will open by itself, for everyone at once.",
      {
        mock: "countdown",
        says: "The form's page before it opens: the league, the day and time it opens, a countdown, and a button to log in and be ready.",
      },
      {
        list: [
          "Times are in your league's time zone, and the page says which.",
          "Captains can make their account and get their answers ready early, so opening time isn't a typing race.",
          "Spots go in the order teams finish signing up. A spot is held for a few minutes while a captain pays.",
          "`Early sign-up` and `Closes` can have a time too. Without one, it's the start of the day, or the end of it for `Closes`.",
        ],
      },
    ],
  },
  {
    id: "full",
    title: "When a league fills up",
    blocks: [
      "Each league stops at its **Max number of teams**, from League settings. Teams after that go on the waitlist, in order. They don't pay. A captain sees only their own place, like **3rd in line**, never which teams are ahead.",
      {
        mock: "states",
        says: "The button on the season's page changes by itself: before it opens, open with spots left, full with a waitlist, asking for a spot when teams are approved manually, and closed.",
      },
      {
        list: [
          "When a team drops out, you'll choose who gets the spot. The next in line is at the top.",
          "They get a payment request, and a few days to pay before you offer it to someone else.",
          "`Limit: 16 teams` uses a different number for this form. `Waitlist: no` closes sign-ups when it's full.",
        ],
      },
    ],
  },
  {
    id: "approve",
    title: "Approve teams yourself (optional)",
    blocks: [
      "You don't have to approve anyone: without this, teams get in and pay as they sign up, until the league is full. If you'd rather see everyone first and then decide, write `Approve: manual`. **Every team then starts on the waitlist**, and nobody pays when they sign up.",
      "**Try it:** answer Yes to last winter, and it asks for the old team name.",
      { form: MANUAL },
      "When you're ready, tick the teams you want and approve them together.",
      {
        mock: "approve",
        says: "A list of the teams waiting, with a tick box for each, how many spots are left, and one Approve button for the ticked teams.",
      },
      "Approving sends each captain a payment request, by text or email. The team lands in your season once it's paid. If they don't pay in time, you'll get a note and can offer the spot to someone else.",
      { mock: "request", says: "The message a captain gets: you're in, the amount, the day it's due, and a button to pay." },
    ],
  },
  {
    id: "early",
    title: "Let some teams in early",
    blocks: [
      "Give returning teams, or anyone you choose, a head start. Add `Early sign-up: July 25, 2027` to the form, then paste their emails under **Early sign-up** in the season's Registration. Each one gets a personal link that works before everyone else's, and opens right at that league's form.",
      { mock: "early", says: "A list of invited emails with their team, and whether each link was sent, opened or used." },
      {
        list: [
          "**Add last season's captains** fills in the list for you.",
          "A link works for one team, so passing it around doesn't let others in.",
          "You can hold spots for them. Spots nobody took open up to everyone on opening day.",
          "The emails stay on that page. Never put them in the form's text.",
        ],
      },
    ],
  },
  {
    id: "accounts",
    title: "Captains have an account",
    blocks: [
      "To sign up a team, a captain makes a RecGames account with their email. It's a new kind of account, **Player**, next to **Owner** and **Admin**: it opens only their own teams, never your admin pages.",
      {
        mock: "account",
        says: "The captain's page: each of their teams with where it stands (in and paid, or its place on the waitlist), their roster, and a button to pay or edit.",
      },
      {
        list: [
          "They see where each team stands, pay what they owe, and change their roster until you lock it.",
          "Next season, their name and contact info are already filled in, and they can bring the same team back.",
          "Signing up with the email you already have for a player connects the two, once they've confirmed it's theirs.",
          "Players on a roster don't need an account.",
        ],
      },
    ],
  },
  {
    id: "pages",
    title: "Pages that depend on an answer",
    blocks: [
      "Send returning captains one way and new captains another. Put `Only if` right under a section's title, and the whole section shows only after that answer. Add `Pages: one per section` to make each section its own page. **Try it:** answer Yes, press Next, then go back and answer No.",
      { form: PAGES },
    ],
  },
  {
    id: "team-info",
    title: "Rosters and anything else you want to know",
    blocks: [
      "Ask for whatever helps you plan. `[roster 8 to 14]` takes just the players' names, and `[players 8 to 14]` asks for an email or phone for each one too. **Try it:** add a player and pick some extras.",
      { form: ROSTER },
      "You pick which answers show as columns in your list of teams, so you can compare them side by side.",
    ],
  },
  {
    id: "rules",
    title: "The rules for writing one",
    blocks: [
      "Each line's first mark says what it is. Anything without a mark is text people read.",
      {
        head: ["Type", "What you get"],
        rows: [
          ["`# Fall sign-up`", "The form's title, once, at the top"],
          ["`Price: $400`", "A setting. They go under the title and its text, before the first section"],
          ["`## Your team`", "A new section"],
          ["`? Team name`", "A question"],
          ["`? Team name*`", "A question they have to answer"],
          ["`? Phone [phone]`", "A question of a certain type, from the list below"],
          ["`- Beginner`", "A choice, under its question"],
          ["`- 10 shirts +$120`", "A choice that adds to the price. `-$50` takes some off"],
          ["`> We'll send a picture`", "A small note under the question"],
          [
            "`Only if: Shirts is Yes`",
            "Asks the question above it only after that answer. Right under a `##` title, it's for the whole section",
          ],
        ],
      },
      "If a line doesn't make sense, the preview will say which one and how to fix it. Nothing opens until it's right.",
    ],
  },
  {
    id: "types",
    title: "Every kind of question",
    blocks: [
      {
        head: ["Write", "What it asks"],
        rows: [
          ...Object.entries(QUESTION_TYPES).map(([type, what]) => [`\`[${type}]\``, what]),
          ["`[roster 6 to 12]`", "The players' names, at least 6 and at most 12"],
          ["`[players 6 to 12]`", "The same, with an email or phone for each. They're added to the team"],
        ],
      },
      { form: EVERYTHING },
    ],
  },
  {
    id: "settings",
    title: "Settings",
    blocks: [
      {
        head: ["Write", "What it does"],
        rows: [
          [
            "`Opens: August 1, 2027 at noon`",
            "When it opens, in your league's time zone. Times look like `noon` or `7:30 PM`. Without this line, it opens when you say so",
          ],
          ["`Early sign-up: July 25, 2027 at 9 AM`", "When early links start to work"],
          ["`Closes: August 27, 2027`", "The last day to sign up"],
          [
            "`Approve: manual`",
            "Everyone starts on the waitlist, and you choose. Without it (or with `Approve: automatic`), teams get in right away until it's full",
          ],
          ["`Limit: 16 teams`", "Instead of the league's **Max number of teams**"],
          ["`Waitlist: no`", "Closes sign-ups when it's full, with no waitlist"],
          ["`Pages: one per section`", "Each section is its own page, with Next and Back. Without it, the form is one long page"],
          ["`Price: $400`", "What a team pays. Leave it out if it's free"],
          ["`Price: $60 per player`", "The price for each player on the roster"],
          ["`Price: $350 until August 15, then $400`", "An early price"],
          [
            "`Deposit: $100`",
            "Pay this much to get in, and the rest by the closing day. A team you approve later has `Pay within` for all of it",
          ],
          ["`Pay within: 3 days`", "How long an approved team has to pay"],
          ["`Waiver: every player`", "Each player signs your organization's waiver. `Waiver: captain only` asks just the captain"],
          ["`Code: RETURNING $25 off`", "A discount code people can type in. The code itself never shows on the form"],
        ],
      },
    ],
  },
  {
    id: "waivers",
    title: "Waivers",
    blocks: [
      "Your organization will keep its waiver in one place. Add `Waiver: every player` to a form, and **each player signs for themselves**. A captain can't sign for the whole team.",
      {
        mock: "sign",
        says: "What a player sees: the team, the waiver's words, a birth date, a box to agree, a place to type their name, and a Sign button.",
      },
      {
        list: [
          "The captain gets one link to send to the team. Players sign on their phone, with no account.",
          "Under 18? It'll ask for a parent or guardian to sign instead.",
          "A team gets its spot before everyone has signed. The captain and your admins see who's missing, and can send a reminder.",
          "Each signature is kept with the name, the time, and the exact words they agreed to. If you change the waiver, old signatures keep the old words.",
          "New players added during the season get asked too.",
        ],
      },
      {
        mock: "waivers",
        says: "A team's waivers: 7 of 9 signed, each player with the day they signed or Not signed, and a Remind button.",
      },
      "RecGames won't write your waiver or check it. Have a lawyer in your state approve the words, and ask about players under 18: some states limit what a parent can sign away.",
    ],
  },
  {
    id: "refunds",
    title: "Refunds",
    blocks: [
      "Only your admins can give a refund, from the team's sign-up. RecGames asks you to confirm, because a full refund gives up the team's spot.",
      {
        head: ["Refund", "What happens"],
        rows: [
          ["All of it", "The team loses its spot, and you can offer it to the next team on the waitlist"],
          ["Part of it", "The team keeps its spot. Good for a rained-out week or a discount they missed"],
          ["After the schedule is made", "You'll be warned first, and can keep the team's games for whoever takes its place"],
        ],
      },
      "The captain gets a note either way. If they sign up again, they go to the back of the line. Stripe usually keeps its own card fee on a refund, so that part comes out of your account.",
    ],
  },
  {
    id: "you",
    title: "What you'll see",
    blocks: [
      "Every answer lands in RecGames, under **Registration** on the season's dashboard.",
      {
        mock: "signups",
        says: "Every team in one list: team, captain, division and payment, with totals for teams in, paid and still owed.",
      },
      {
        list: [
          "Every sign-up in one list, by league, with who has paid and what they still owe.",
          "Change an answer, move a team to another division or league, or give a refund.",
          "Send a payment request again, or mark a team paid in cash.",
          "Send every answer to a **Google Sheet**, a row for each team and a column for each question, or download it for Excel.",
        ],
      },
      "A captain who gets in and pays will see this, and get it by email:",
      { mock: "receipt", says: "The team is in, its season and start date, and what was paid for." },
    ],
  },
  {
    id: "money",
    title: "Money and private info",
    blocks: [
      {
        list: [
          "Teams will pay with Stripe, straight into your organization's own account. RecGames never holds your money.",
          "RecGames will take a small cut of paid sign-ups, on top of Stripe's card fee.",
          "You'll choose who pays the fees: your organization, or the team at checkout where card rules and your state allow it.",
          "Card numbers are typed on Stripe's page and never reach RecGames.",
          "Phone numbers, emails, signatures and files are only for your admins. They never show on your public pages.",
        ],
      },
    ],
  },
];

const FOR_AGENTS = `# Write a registration form for RecGames (coming soon)

**This isn't live yet.** RecGames can't open or take payments with these forms today. Say so when you give someone a form, and tell them to keep the text for when it opens.

You are helping a rec sports league organizer write a sign-up form for their season. They will paste your answer into a text box on RecGames. They may not be technical.

## How to answer

- Ask first for anything that matters and is missing: which league and season it's for, the days it opens and closes, whether teams get in right away or are approved manually, whether some teams sign up early, the price and any early price, divisions, whether they want rosters (names only, or contact info too), extras, and whether players sign a waiver. Ask everything at once, and briefly.
- Never invent prices, dates, rules or legal text. Use an obvious placeholder such as \`$PRICE\`, and list every placeholder after the form.
- For a waiver, use the setting \`Waiver: every player\`. Never put a waiver's words in the form or write one: the organization keeps its own, and a lawyer should check it. A captain can't sign for other players.
- Give the whole form as one plain text block, ready to paste. When you change it, give all of it again.
- Keep it short. Ask only what the organizer will use, and put the easy questions first.
- Don't ask for card numbers, passwords, ID numbers, or health details beyond what the organizer says they need.
- Use the special types where they fit, so the answers land in the season: \`[team name]\`, \`[team color]\`, \`[captain]\`, \`[roster 6 to 12]\` and \`[players 6 to 12]\`. Don't ask for a captain's name, email and phone as three questions.
- A sign-up is for a team, never one player. A form for teams should have \`[team name]\` and \`[captain]\`. Never ask which league: RecGames asks that first by itself.
- Captains sign in first, so \`[captain]\` fills itself in from their account.
- \`Approve: manual\` is optional. Leave it out unless they want to choose teams.
- Ask for names only (\`[roster …]\`) unless the organizer needs contact info. Never put anyone's email or phone in the form's text: early sign-up emails are typed in on RecGames.
- With \`Approve: manual\`, say on the form that they only pay if they get in, and leave out \`Waitlist: no\`.

## Exact rules

- One thing to a line. Spaces at the start of a line and empty lines don't matter.
- The first line is \`# Title\`. Then any text, then settings, then sections. A setting after the first section is a mistake, and so is text between the settings and the first section.
- Dates are written \`August 1, 2027\`, and with a time \`August 1, 2027 at noon\` or \`August 1, 2027 at 7:30 PM\`. Ask what time it opens. The day in an early price has no year: \`until August 15\`.
- A question is \`? Words\`, then \`*\` if they must answer it, then its type in square brackets: \`? Email* [email]\`. No type means one line of text.
- Under a question, in any order: its choices (\`- Choice\`), one note (\`> Note\`) and one \`Only if: Question is Answer\`. \`Only if\` right under a section's title is for the whole section. For pages, add the setting \`Pages: one per section\`: good for sending returning and new captains different ways.
- \`[pick one]\`, \`[pick any]\` and \`[dropdown]\` need at least two choices.
- \`Only if\` names a question above it, word for word without the \`*\`, and one of its answers. For \`[yes or no]\`, the answer is \`Yes\` or \`No\`.
- Two questions can't have the same words.
- No square brackets in a question's words.
- A choice's price goes last on its line: \`+$120\` or \`-$50\`. Whole dollars, or dollars and cents. No other \`$\` in a choice.
- \`Price: $60 per player\` needs a \`[roster … to …]\` or \`[players … to …]\` question that's always asked: no \`Only if\` on it or on its section.
- No HTML and no Markdown beyond the marks here.

## Check before you answer

1. Every type is spelled exactly as in the table.
2. Every \`Only if\` matches a question and an answer above it.
3. No made-up facts, and every placeholder listed.
4. You said it's coming soon.`;

function blockMarkdown(b: RegistrationBlock): string {
  if (typeof b === "string")
    return b.replace(/ ?\*\*Try it:\*\*.*$/, "").replace("First, all you'd write. Then the form it makes.", "All you'd write:");
  if ("mock" in b) return `(A screen: ${b.says})`;
  if ("form" in b && b.leagues)
    return "(A screen: the leagues that are open, each with its price and spots left, then the form of the one picked.)";
  if ("form" in b) return `\`\`\`text\n${b.form}\n\`\`\``;
  if ("list" in b) return b.list.map((t) => `- ${t}`).join("\n");
  if ("steps" in b) return b.steps.map((t, i) => `${i + 1}. ${t}`).join("\n");
  return [b.head, b.head.map(() => "---"), ...b.rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

/** Everything an agent needs to write a form: its instructions, then the guide people read. */
export function agentMarkdown(): string {
  const guide = SECTIONS.map((s) => `## ${s.title}\n\n${s.blocks.map(blockMarkdown).filter(Boolean).join("\n\n")}`).join("\n\n");
  return `${FOR_AGENTS}\n\n# The guide the organizer sees\n\n${INTRO}\n\n${guide}\n`;
}
