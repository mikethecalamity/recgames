// A registration form written as plain text, read into its parts. Coming soon: only the help page's examples use it so far.
// The rules are in registration-guide.ts.

/** What a question can be, with what the guide says about it. `[roster 6 to 12]` and `[players 6 to 12]` carry numbers, so they're apart. */
export const QUESTION_TYPES = {
  text: "One line of text. You can leave this one out",
  "long text": "A bigger box, for a few sentences",
  email: "An email address",
  phone: "A phone number",
  number: "A number",
  date: "A day on the calendar",
  "yes or no": "Two buttons",
  "pick one": "One of the choices listed under it",
  "pick any": "Any number of the choices listed under it",
  dropdown: "One choice from a menu. Best for more than six",
  checkbox: "One box to tick, such as agreeing to your rules",
  file: "A picture or PDF",
  signature: "Their typed name and the date, for a waiver",
  league: "Which league they want, from the ones you've opened, with the spots left and price of each",
  "team name": "Becomes the team's name in the season",
  "team color": "Becomes the team's color",
  captain: "The captain's name, email and phone, from their account. They get the payment request",
} as const;
export type QuestionType = keyof typeof QUESTION_TYPES | "roster" | "players";

const DOLLARS = String.raw`\$(\d[\d,]*(?:\.\d\d)?)`;
const PRICE = new RegExp(`^${DOLLARS}( per player)?(?: until (.+), then ${DOLLARS}(?: per player)?)?$`, "i");
/** A day, with a time if it matters: "August 1, 2027 at noon", "August 1, 2027 at 7:30 PM" */
const DATE = /^[A-Z][a-z]+ \d{1,2}, \d{4}(?: at (?:noon|\d{1,2}(?::[0-5]\d)? [AP]M))?$/;

/** Each setting: what it has to look like, and an example for when it doesn't */
const SETTINGS = {
  opens: [DATE, "August 1, 2027 at noon, or August 1, 2027 at 7:30 PM"],
  "early sign-up": [DATE, "July 25, 2027"],
  closes: [DATE, "August 27, 2027"],
  limit: [/^\d+ teams$/, "16 teams"],
  waitlist: [/^(yes|no)$/i, "yes or no"],
  approve: [/^(right away|by hand)$/i, "right away or by hand"],
  price: [PRICE, "$400, $60 per player, or $350 until August 15, then $400"],
  deposit: [new RegExp(`^${DOLLARS}$`), "$100"],
  "pay within": [/^\d+ days$/, "3 days"],
  code: [new RegExp(`^\\S+ ${DOLLARS} off$`, "i"), "RETURNING $25 off"],
} as const satisfies Record<string, readonly [RegExp, string]>;
export type Setting = keyof typeof SETTINGS;
export const SETTING_NAMES = Object.keys(SETTINGS) as Setting[];

export interface Choice {
  label: string;
  /** Dollars it adds; less than 0 takes off */
  adds: number;
}
export interface Question {
  kind: "question";
  label: string;
  type: QuestionType;
  required: boolean;
  hint: string | null;
  choices: Choice[];
  /** Only asked when that question has that answer */
  when: { question: string; answer: string } | null;
  /** How many, for a roster */
  count: { min: number; max: number } | null;
}
export type FormItem = Question | { kind: "text"; text: string };
export interface RegistrationForm {
  title: string;
  intro: string[];
  settings: Partial<Record<Setting, string>>;
  sections: { title: string; items: FormItem[] }[];
  /** What a person has to fix, with its line */
  problems: string[];
}

const amount = (text: string) => Number(text.replaceAll(",", ""));

/** "$350 until August 15, then $400", "$60 per player" or "$400" */
export function readPrice(text: string | undefined) {
  const m = PRICE.exec(text?.trim() ?? "");
  return m && { now: amount(m[1]), perPlayer: !!m[2], until: m[3] ?? null, later: m[4] ? amount(m[4]) : null };
}

/** The answers a question can have, when they're known */
const answersOf = (q: Question) =>
  q.type === "yes or no" ? ["Yes", "No"] : q.type === "checkbox" ? ["Yes"] : q.choices.length ? q.choices.map((c) => c.label) : null;

export function readForm(source: string): RegistrationForm {
  const form: RegistrationForm = { title: "", intro: [], settings: {}, sections: [], problems: [] };
  const questions = new Map<string, Question>();
  let last: Question | null = null;
  source.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    const problem = (text: string) => void form.problems.push(`Line ${i + 1}: ${text}`);
    if (!line) return;
    if (line.startsWith("## ")) {
      form.sections.push({ title: line.slice(3).trim(), items: [] });
      last = null;
    } else if (line.startsWith("# ")) form.title = line.slice(2).trim();
    else if (line.startsWith("?")) {
      last = null;
      // Words, then * if it's required, then [type]
      const m = /^\?\s*([^[\]]*[^[\]*\s])\s*(\*)?\s*(?:\[([^[\]]+)\])?$/.exec(line);
      if (!m) return problem("a question goes: ? Words* [type]");
      const label = m[1];
      const type = (m[3] ?? "text").trim().toLowerCase();
      const many = /^(roster|players) (\d+) to (\d+)$/.exec(type);
      if (!many && !Object.hasOwn(QUESTION_TYPES, type)) return problem(`there's no question type called [${m[3]}]`);
      if (many && Number(many[2]) > Number(many[3])) return problem(`${many[2]} is more than ${many[3]}`);
      if (questions.has(label)) return problem(`"${label}" is asked twice`);
      last = {
        kind: "question",
        label,
        type: (many ? many[1] : type) as QuestionType,
        required: !!m[2],
        hint: null,
        choices: [],
        when: null,
        count: many && { min: Number(many[2]), max: Number(many[3]) },
      };
      questions.set(label, last);
      if (!form.sections.length) form.sections.push({ title: "", items: [] });
      form.sections.at(-1)!.items.push(last);
    } else if (line.startsWith("- ") && last) {
      const m = new RegExp(`^(.*\\S)\\s+([+-])${DOLLARS}$`).exec(line.slice(2).trim());
      if (!m && line.includes("$")) return problem("a choice's price goes last, like: - 10 shirts +$120");
      last.choices.push(m ? { label: m[1], adds: Number(m[2] + amount(m[3])) } : { label: line.slice(2).trim(), adds: 0 });
    } else if (line.startsWith("> ") && last) last.hint = line.slice(2).trim();
    else if (/^only if:/i.test(line) && last) {
      const rest = line.slice("only if:".length).trim();
      // The longest name first, so a question with "is" in it still matches
      const about = [...questions.values()]
        .filter((q) => q !== last && rest.startsWith(`${q.label} is `))
        .sort((a, b) => b.label.length - a.label.length)[0];
      if (!about) return problem("Only if has to name a question above it, like: Only if: Shirts is Yes");
      last.when = { question: about.label, answer: rest.slice(about.label.length + " is ".length) };
    } else {
      const m = /^([a-z][a-z -]*):\s*(.+)$/i.exec(line);
      const name = m?.[1].toLowerCase() as Setting;
      if (m && Object.hasOwn(SETTINGS, name)) {
        const [looks, like] = SETTINGS[name];
        if (form.sections.length) return problem(`${m[1]} is a setting, so it goes above the first section`);
        if (!looks.test(m[2])) return problem(`${m[1]} should look like: ${like}`);
        form.settings[name] = m[2];
      } else if (form.sections.length) {
        form.sections.at(-1)!.items.push({ kind: "text", text: line });
        last = null;
      } else if (Object.keys(form.settings).length) problem("this isn't a setting. Text goes above the settings, or in a section");
      else form.intro.push(line);
    }
  });
  if (!form.title) form.problems.push("Give the form a title on its first line, like: # Fall sign-up");
  const all = [...questions.values()];
  for (const q of all) {
    if (["pick one", "pick any", "dropdown"].includes(q.type) && q.choices.length < 2)
      form.problems.push(`"${q.label}" needs at least two choices, each on its own line starting with -`);
    const about = q.when && questions.get(q.when.question)!;
    const known = about && answersOf(about);
    if (known && !known.includes(q.when!.answer))
      form.problems.push(`"${q.label}" waits for "${q.when!.answer}", but the answers to "${about.label}" are ${known.join(", ")}`);
  }
  if (readPrice(form.settings.price)?.perPlayer && !all.some((q) => q.count))
    form.problems.push("A price per player needs a roster question, like: ? Players* [roster 6 to 12]");
  return form;
}

export type Answers = Record<string, string | string[] | number>;
/** A league open for sign-ups. `left`: spots; none means the waitlist */
export interface OpenLeague {
  name: string;
  left: number;
  price: number;
}

const questionsOf = (form: RegistrationForm) => form.sections.flatMap((s) => s.items.filter((x): x is Question => x.kind === "question"));

/** Whether a question is asked, given the answers so far. A question that waits on a hidden one is hidden too. */
export function isAsked(form: RegistrationForm, q: Question, answers: Answers): boolean {
  if (!q.when) return true;
  // Only questions above it can be named, so this ends
  const about = questionsOf(form).find((x) => x.label === q.when!.question);
  if (!about || !isAsked(form, about, answers)) return false;
  return [answers[about.label]].flat().includes(q.when.answer);
}

/** The league picked in a [league] question, if there is one. */
export const pickedLeague = (form: RegistrationForm, answers: Answers, leagues: OpenLeague[]) =>
  leagues.find((l) => questionsOf(form).some((q) => q.type === "league" && answers[q.label] === l.name));

/** Whether a team pays only once it's let in: teams are approved by hand, or the league they picked is full. */
export const paysLater = (form: RegistrationForm, league: OpenLeague | undefined) =>
  form.settings.approve?.toLowerCase() === "by hand" || league?.left === 0;

/** The price, then each choice that changes it. */
export function priceLines(form: RegistrationForm, answers: Answers, leagues: OpenLeague[] = []): { label: string; amount: number }[] {
  const league = pickedLeague(form, answers, leagues);
  const price = readPrice(form.settings.price);
  const asked = questionsOf(form).filter((q) => isAsked(form, q, answers));
  const roster = asked.find((q) => q.count);
  const count = Number((roster && answers[roster.label]) ?? roster?.count!.min ?? 1);
  const base = league
    ? { label: league.name, amount: league.price }
    : price && {
        label: price.perPlayer ? `${count} players at $${price.now}` : "Sign-up",
        amount: price.now * (price.perPlayer ? count : 1),
      };
  return [
    ...(base ? [base] : []),
    ...asked.flatMap((q) =>
      q.choices
        .filter((c) => c.adds && [answers[q.label]].flat().includes(c.label))
        .map((c) => ({ label: `${q.label}: ${c.label}`, amount: c.adds })),
    ),
  ];
}
