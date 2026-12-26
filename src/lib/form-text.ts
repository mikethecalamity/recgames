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
  signature: "Their typed name and the date. For a waiver, use the `Waiver` setting",
  "team name": "Becomes the team's name in the season",
  "team color": "Becomes the team's color",
  captain: "The captain's name, email and phone, from their account. They get the payment request",
} as const;
export type QuestionType = keyof typeof QUESTION_TYPES | "roster" | "players";

const DOLLARS = String.raw`\$(\d[\d,]*(?:\.\d\d)?)`;
const DAY = "(?:January|February|March|April|May|June|July|August|September|October|November|December) (?:[1-9]|[12]\\d|3[01])";
const PRICE = new RegExp(`^${DOLLARS}( per player)?(?: until (${DAY}), then ${DOLLARS}( per player)?)?$`, "i");
/** A day, with a time if it matters: "August 1, 2027 at noon", "August 1, 2027 at 7:30 PM" */
const DATE = new RegExp(`^${DAY}, \\d{4}(?: at (?:noon|(?:1[0-2]|[1-9])(?::[0-5]\\d)? [AP]M))?$`);

/** Each setting: what it has to look like, and an example for when it doesn't */
const SETTINGS = {
  opens: [DATE, "August 1, 2027 at noon, or August 1, 2027 at 7:30 PM"],
  "early sign-up": [DATE, "July 25, 2027"],
  closes: [DATE, "August 27, 2027"],
  limit: [/^[1-9]\d* teams$/, "16 teams"],
  waitlist: [/^(yes|no)$/i, "yes or no"],
  approve: [/^(automatic|manual)$/i, "automatic or manual"],
  pages: [/^one per section$/i, "one per section"],
  price: [PRICE, "$400, $60 per player, or $350 until August 15, then $400"],
  deposit: [new RegExp(`^${DOLLARS}$`), "$100"],
  "pay within": [/^[1-9]\d* days$/, "3 days"],
  waiver: [/^(every player|captain only)$/i, "every player, or captain only"],
  code: [new RegExp(`^\\S+ ${DOLLARS} off$`, "i"), "RETURNING $25 off"],
} as const satisfies Record<string, readonly [RegExp, string]>;
export type Setting = keyof typeof SETTINGS;
export const SETTING_NAMES = Object.keys(SETTINGS) as Setting[];

export interface Choice {
  label: string;
  /** Dollars it adds; less than 0 takes off */
  adds: number;
}
interface Condition {
  question: string;
  answer: string;
}
export interface Question {
  kind: "question";
  label: string;
  type: QuestionType;
  required: boolean;
  hint: string | null;
  choices: Choice[];
  /** Only asked when that question has that answer */
  when: Condition | null;
  /** How many, for a roster */
  count: { min: number; max: number } | null;
}
export type FormItem = Question | { kind: "text"; text: string };
export interface RegistrationForm {
  title: string;
  intro: string[];
  settings: Partial<Record<Setting, string>>;
  sections: { title: string; when: Condition | null; items: FormItem[] }[];
  /** What a person has to fix, with its line */
  problems: string[];
}

const amount = (text: string) => Number(text.replaceAll(",", ""));

/** "$350 until August 15, then $400", "$60 per player" or "$400" */
export function readPrice(text: string | undefined) {
  const m = PRICE.exec(text?.trim() ?? "");
  return m && { now: amount(m[1]), perPlayer: !!(m[2] ?? m[5]), until: m[3] ?? null, later: m[4] ? amount(m[4]) : null };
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
      form.sections.push({ title: line.slice(3).trim(), when: null, items: [] });
      last = null;
    } else if (line.startsWith("# ")) {
      if (form.title) return problem("a form has one title. A section starts with ##");
      form.title = line.slice(2).trim();
    } else if (/^(#{3,}|##?[^\s#]|[->]\S)/.test(line))
      return problem("leave a space after the mark: # Title, ## Section, - Choice or > Note");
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
      if (!form.sections.length) form.sections.push({ title: "", when: null, items: [] });
      form.sections.at(-1)!.items.push(last);
    } else if (line.startsWith("- ") && last) {
      const m = new RegExp(`^(.*\\S)\\s+([+-])${DOLLARS}$`).exec(line.slice(2).trim());
      if ((m ? m[1] : line).includes("$")) return problem("a choice's price goes last, like: - 10 shirts +$120");
      last.choices.push(m ? { label: m[1], adds: Number(m[2] + amount(m[3])) } : { label: line.slice(2).trim(), adds: 0 });
    } else if (line.startsWith("> ") && last) {
      if (last.hint) return problem("a question has one note");
      last.hint = line.slice(2).trim();
    } else if (/^[->] /.test(line)) return problem("choices and notes go right under their question");
    else if (/^only if:/i.test(line)) {
      // Right under a section's title, it's for the whole section
      const section = form.sections.at(-1);
      const target = last ?? (section?.items.length ? null : section);
      if (!target) return problem("Only if goes right under its question, or its section's title");
      if (target.when) return problem("only one Only if each");
      const rest = line.slice("only if:".length).trim();
      // The longest name first, so a question with "is" in it still matches
      const about = [...questions.values()]
        .filter((q) => q !== last && rest.startsWith(`${q.label} is `))
        .sort((a, b) => b.label.length - a.label.length)[0];
      if (!about) return problem("Only if has to name a question above it, like: Only if: Shirts is Yes");
      target.when = { question: about.label, answer: rest.slice(about.label.length + " is ".length) };
    } else {
      const m = /^([a-z][a-z -]*):\s*(.+)$/i.exec(line);
      const name = m?.[1].toLowerCase() as Setting;
      if (m && Object.hasOwn(SETTINGS, name)) {
        const [looks, like] = SETTINGS[name];
        if (form.sections.length) return problem(`${m[1]} is a setting, so it goes above the first section`);
        if (!looks.test(m[2])) return problem(`${m[1]} should look like: ${like}`);
        if (form.settings[name]) return problem(`${m[1]} is set twice`);
        form.settings[name] = m[2];
      } else if (form.sections.length) {
        form.sections.at(-1)!.items.push({ kind: "text", text: line });
        last = null;
      } else if (Object.keys(form.settings).length) problem("this isn't a setting. Text goes above the settings, or in a section");
      else if (m && m[2].startsWith("$")) problem(`there's no setting called ${m[1]}. A price goes: Price: $400`);
      else form.intro.push(line);
    }
  });
  if (!form.title) form.problems.push("Give the form a title on its first line, like: # Fall sign-up");
  const all = [...questions.values()];
  for (const q of all) {
    const picks = ["pick one", "pick any", "dropdown"].includes(q.type);
    if (picks && q.choices.length < 2) form.problems.push(`"${q.label}" needs at least two choices, each on its own line starting with -`);
    if (!picks && q.choices.length) form.problems.push(`"${q.label}" has choices, so it needs a type like [pick one]`);
  }
  for (const [name, when] of [...all.map((q) => [q.label, q.when] as const), ...form.sections.map((s) => [s.title, s.when] as const)]) {
    const about = when && questions.get(when.question)!;
    const known = about && answersOf(about);
    if (known && !known.includes(when.answer))
      form.problems.push(`"${name}" waits for "${when.answer}", but the answers to "${about.label}" are ${known.join(", ")}`);
  }
  if (readPrice(form.settings.price)?.perPlayer && !rosterOf(form))
    form.problems.push("A price per player needs a roster question that's always asked, like: ? Players* [roster 6 to 12]");
  if (/^manual$/i.test(form.settings.approve ?? "") && /^no$/i.test(form.settings.waitlist ?? ""))
    form.problems.push("With Approve: manual, every team starts on the waitlist, so take out Waitlist: no");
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

/** Whether a section or a question is shown, given the answers so far. What waits on something hidden is hidden too. */
export function isShown(form: RegistrationForm, when: Condition | null, answers: Answers): boolean {
  if (!when) return true;
  // Only questions above it can be named, so this ends
  const about = questionsOf(form).find((x) => x.label === when.question);
  return !!about && isAsked(form, about, answers) && [answers[about.label]].flat().includes(when.answer);
}
export const isAsked = (form: RegistrationForm, q: Question, answers: Answers): boolean =>
  isShown(form, form.sections.find((s) => s.items.includes(q))!.when, answers) && isShown(form, q.when, answers);

/** Whether a team pays only once it's let in: teams are approved manually, or its league is full. */
export const paysLater = (form: RegistrationForm, league?: OpenLeague) =>
  form.settings.approve?.toLowerCase() === "manual" || league?.left === 0;

/** The roster a price per player counts: the first one that's always asked. */
const rosterOf = (form: RegistrationForm) =>
  questionsOf({ ...form, sections: form.sections.filter((s) => !s.when) }).find((q) => q.count && !q.when);

/** The price (the league's own, when it has one), then each choice that changes it. */
export function priceLines(form: RegistrationForm, answers: Answers, league?: OpenLeague): { label: string; amount: number }[] {
  const price = readPrice(form.settings.price);
  const asked = questionsOf(form).filter((q) => isAsked(form, q, answers));
  const roster = rosterOf(form);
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
