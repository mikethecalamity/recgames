import type { Block } from "./custom-pages-guide";
import { QUESTION_TYPES } from "./form-text";

// The registration forms guide, once: /help/registration shows it, and "Copy Markdown for AI" gives it to an agent with more detail.
// Coming soon: nothing here works yet, so it's what we plan (Mike, Dec 26). Every example is made up, and its form is made from its text.

export type RegistrationBlock =
  | Exclude<Block, { code: string }>
  /** A form's text, and the form it makes */
  | { form: string }
  /** A picture of a screen, drawn by the page */
  | { mock: "states" | "signups" | "receipt" };
export type RegistrationSection = { id: string; title: string; blocks: RegistrationBlock[] };

export const INTRO =
  "Teams and players will sign up and pay on your own RecGames site. You write the form as plain text, or have an AI write it, and RecGames turns it into a real form. Paid teams go straight into your season.";

const TEAM = `# Fall volleyball: team sign-up
Tuesday nights at Riverside Park, September 7 to November 23.

For: a team
Season: Fall 2027
Opens: August 1, 2027
Closes: August 27, 2027
Limit: 16 teams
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
? Who's the captain?* [captain]

## Rules
? My team has read the house rules* [checkbox]`;

const PLAYER = `# Winter hoops: join as a player
No team? We'll find you one.

For: a player
Season: Winter 2028
Closes: December 10, 2027
Price: $60

## About you
? Your info* [player]
? How long have you played?* [pick one]
- New to it
- A few years
- Since school
? Nights you can play* [pick any]
- Monday
- Wednesday
- Sunday
? Anyone you'd like to play with? [text]
> We'll try, but can't promise`;

const EVERYTHING = `# Every kind of question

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
? Sign here [signature]`;

const PRICES = `# Spring softball: team sign-up

For: a team
Price: $45 per player
Deposit: $100

## Your roster
? Players* [players 8 to 14]
? Returning team? [pick one]
- No
- Yes -$50
? Extras [pick any]
- Rent a bat bag +$30
- Extra practice night +$75`;

const WHEN = `# Shirts

## Your order
? Do you want shirts?* [yes or no]
? Size* [pick one]
- Small
- Medium
- Large
Only if: Do you want shirts? is Yes
? Name on the back [text]
Only if: Do you want shirts? is Yes`;

const WAIVER = `# Waiver

## Before you play
I know that sports can cause injuries, and I'm playing at my own risk.
? I'm 18 or older* [yes or no]
? Parent or guardian* [text]
Only if: I'm 18 or older is No
? Signature* [signature]`;

export const SECTIONS: RegistrationSection[] = [
  {
    id: "how",
    title: "How it will work",
    blocks: [
      {
        steps: [
          "On your season's dashboard, open **Registration** and choose **Add a form**.",
          "Paste your form's text. A preview beside it shows the real form as you type.",
          "Connect your league's own Stripe account, if you charge.",
          "Choose **Open sign-ups**. A **Sign up** button appears on your public page, and you get a link to share.",
          "Teams sign up and pay. Each one lands in your season with its captain, ready for the schedule.",
        ],
      },
    ],
  },
  {
    id: "example",
    title: "A whole form, start to finish",
    blocks: ["First, all you'd write. Then the form it makes. **Try it:** choose the shirts and watch the total.", { form: TEAM }],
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
          ["`Price: $400`", "A setting. They go under the title, before the first section"],
          ["`## Your team`", "A new section"],
          ["`? Team name`", "A question"],
          ["`? Team name*`", "A question they have to answer"],
          ["`? Phone [phone]`", "A question of a certain type, from the list below"],
          ["`- Beginner`", "A choice, under its question"],
          ["`- 10 shirts +$120`", "A choice that adds to the price. `-$50` takes some off"],
          ["`> We'll send a picture`", "A small note under the question"],
          ["`Only if: Shirts is Yes`", "Asks the question above it only after that answer"],
        ],
      },
      "If a line doesn't make sense, the preview says which one and how to fix it. Nothing opens until it's right.",
    ],
  },
  {
    id: "types",
    title: "Every kind of question",
    blocks: [
      { head: ["Write", "What it asks"], rows: Object.entries(QUESTION_TYPES).map(([type, what]) => [`\`[${type}]\``, what]) },
      "`[players 6 to 12]` asks for a roster: a name and an email or phone for each player, at least 6 and at most 12. They're added to the team.",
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
          ["`For: a team`", "Who's signing up: `a team` or `a player`"],
          ["`Season: Fall 2027`", "The season they go into"],
          ["`Opens: August 1, 2027`", "The day it opens, at midnight in your league's time zone. Without it, it opens when you say so"],
          ["`Closes: August 27, 2027`", "The last day to sign up"],
          ["`Limit: 16 teams`", "Closes by itself when it's full"],
          ["`Waitlist: yes`", "When it's full, people can join a waitlist. Nobody on it pays until you let them in"],
          ["`Price: $400`", "What a sign-up costs. Leave it out if it's free"],
          ["`Price: $60 per player`", "The price for each player on the roster"],
          ["`Price: $350 until August 15, then $400`", "An early price"],
          ["`Deposit: $100`", "Pay this much now, and the rest by the closing day"],
          ["`Code: RETURNING $25 off`", "A discount code people can type in. The code itself never shows on the form"],
        ],
      },
    ],
  },
  {
    id: "players",
    title: "Players without a team",
    blocks: ["A second form can take players one at a time. You put them on teams, or make a team of them.", { form: PLAYER }],
  },
  {
    id: "prices",
    title: "Prices that add up",
    blocks: ["The total follows the answers. **Try it:** change the number of players and pick some extras.", { form: PRICES }],
  },
  {
    id: "only-if",
    title: "Questions that depend on an answer",
    blocks: ["Keep a form short by asking only what matters. **Try it:** say yes to shirts.", { form: WHEN }],
  },
  {
    id: "waivers",
    title: "Waivers",
    blocks: [
      "Put the waiver's words in the form and ask for a signature. Each one is kept with the person's name and the date.",
      { form: WAIVER },
      "RecGames doesn't write waivers or check them. Ask a lawyer what yours should say.",
    ],
  },
  {
    id: "visitors",
    title: "What people see on your site",
    blocks: [
      "The button on your season's page changes by itself.",
      { mock: "states" },
      "After paying, they see this and get it by email.",
      { mock: "receipt" },
    ],
  },
  {
    id: "you",
    title: "What you see",
    blocks: [
      { mock: "signups" },
      {
        list: [
          "Every sign-up in one list, with who has paid and what they still owe.",
          "**Let in** someone from the waitlist, and they get a link to pay.",
          "Change an answer, move a team to another division, or refund a payment.",
          "Download everything as a spreadsheet.",
        ],
      },
    ],
  },
  {
    id: "money",
    title: "Money and private info",
    blocks: [
      {
        list: [
          "The plan is to take payments with Stripe, into your league's own account. RecGames never holds your money.",
          "Card numbers are typed on Stripe's page and never reach RecGames.",
          "Phone numbers, emails, signatures and files are only for your admins. They never show on your public pages.",
        ],
      },
    ],
  },
  {
    id: "tally",
    title: "Already use Tally?",
    blocks: [
      "We're looking at letting you connect a form you made on Tally (tally.so) instead of writing one here. People would fill it in on your RecGames page, and their team would land in your season the same way.",
      {
        head: ["", "Written here", "Made on Tally"],
        rows: [
          ["Who makes it", "You or an AI, as text", "You, on Tally's site"],
          ["The look", "Matches your site, light and dark", "Tally's design"],
          ["Teams and captains in your season", "By itself", "After you match its questions once"],
          ["Limits, waitlist and divisions", "Follow your season", "Set in Tally"],
        ],
      },
    ],
  },
];

const FOR_AGENTS = `# Write a registration form for RecGames (coming soon)

**This isn't live yet.** RecGames can't open or take payments with these forms today, and the rules below may change. Say so when you give someone a form, and tell them to keep the text for when it opens.

You are helping a rec sports league organizer write a sign-up form for their season. They will paste your answer into a text box on RecGames. They may not be technical.

## How to answer

- Ask first for anything that matters and is missing: a team or a player signing up, the season's name, the days it opens and closes, the price and any early price, how many can sign up, divisions, roster size, extras, and the words of any waiver. Ask everything at once, and briefly.
- Never invent prices, dates, rules or legal text. Use an obvious placeholder such as \`$PRICE\`, and list every placeholder after the form.
- Don't write a waiver. Leave a placeholder for their own text, and say a lawyer should check it.
- Give the whole form as one plain text block, ready to paste. When you change it, give all of it again.
- Keep it short. Ask only what the organizer will use, and put the easy questions first.
- Don't ask for card numbers, passwords, ID numbers, or health details beyond what the organizer says they need.
- Use the special types where they fit, so the answers land in the season: \`[team name]\`, \`[team color]\`, \`[captain]\`, \`[player]\` and \`[players 6 to 12]\`. Don't ask for a captain's name, email and phone as three questions.

## Exact rules

- One thing to a line. Spaces at the start of a line and empty lines don't matter.
- The first line is \`# Title\`. Then any text, then settings, then sections. Settings only count before the first \`##\`.
- A question is \`? Words\`, then \`*\` if they must answer it, then its type in square brackets: \`? Email* [email]\`. No type means one line of text.
- Under a question, in any order: its choices (\`- Choice\`), one note (\`> Note\`) and one \`Only if: Question is Answer\`.
- \`[pick one]\`, \`[pick any]\` and \`[dropdown]\` need at least two choices.
- \`Only if\` names a question above it, word for word without the \`*\`, and one of its answers. For \`[yes or no]\`, the answer is \`Yes\` or \`No\`.
- Two questions can't have the same words.
- A choice's price goes last on its line: \`+$120\` or \`-$50\`. Whole dollars, or dollars and cents.
- \`Price: $60 per player\` needs a \`[players … to …]\` question.
- No HTML and no Markdown beyond the marks here.

## Check before you answer

1. Every type is spelled exactly as in the table.
2. Every \`Only if\` matches a question and an answer above it.
3. No made-up facts, and every placeholder listed.
4. You said it's coming soon.`;

function blockMarkdown(b: RegistrationBlock): string | null {
  if (typeof b === "string")
    return b.replace(/ ?\*\*Try it:\*\*.*$/, "").replace("First, all you'd write. Then the form it makes.", "All you'd write:");
  if ("mock" in b) return null;
  if ("form" in b) return `\`\`\`text\n${b.form}\n\`\`\``;
  if ("list" in b) return b.list.map((t) => `- ${t}`).join("\n");
  if ("steps" in b) return b.steps.map((t, i) => `${i + 1}. ${t}`).join("\n");
  return [b.head, b.head.map(() => "---"), ...b.rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

/** Everything an agent needs to write a form: its instructions, then the guide people read. */
export function agentMarkdown(): string {
  const guide = SECTIONS.map((s) => `## ${s.title}\n\n${s.blocks.flatMap((b) => blockMarkdown(b) ?? []).join("\n\n")}`).join("\n\n");
  return `${FOR_AGENTS}\n\n# The guide the organizer sees\n\n${INTRO}\n\n${guide}\n`;
}
