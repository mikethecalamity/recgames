// A registration form written as plain text, read into its parts. Coming soon: only the help page's examples use it so far.
// The rules are in registration-guide.ts.

/** What a question can be, with what the guide says about it. `[players 6 to 12]` carries numbers, so it's matched apart. */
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
  "team name": "Becomes the team's name in the season",
  "team color": "Becomes the team's color",
  captain: "Name, email and phone. They become the team's captain",
  player: "Name, email and phone of the person signing up. They become a player",
} as const;
export type QuestionType = keyof typeof QUESTION_TYPES | "players";

export const SETTINGS = ["for", "season", "opens", "closes", "limit", "price", "deposit", "waitlist", "code"] as const;
export type Setting = (typeof SETTINGS)[number];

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
  players: { min: number; max: number } | null;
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

/** "$350 until August 1, then $400", "$60 per player" or "$400" */
export function readPrice(text: string | undefined) {
  const m = /^\$(\d+(?:\.\d\d)?)( per player)?(?: until (.+), then \$(\d+(?:\.\d\d)?)(?: per player)?)?$/i.exec(text?.trim() ?? "");
  return m && { now: Number(m[1]), perPlayer: !!m[2], until: m[3] ?? null, later: m[4] ? Number(m[4]) : null };
}

const readChoice = (text: string): Choice => {
  const m = /^(.*?)\s*([+-])\$(\d+(?:\.\d\d)?)$/.exec(text);
  return m ? { label: m[1], adds: Number(`${m[2]}${m[3]}`) } : { label: text, adds: 0 };
};

export function readForm(source: string): RegistrationForm {
  const form: RegistrationForm = { title: "", intro: [], settings: {}, sections: [], problems: [] };
  const questions = new Map<string, Question>();
  let last: Question | null = null;
  source.split("\n").forEach((raw, i) => {
    const line = raw.trim();
    const problem = (text: string) => form.problems.push(`Line ${i + 1}: ${text}`);
    if (!line) return;
    if (line.startsWith("## ")) {
      form.sections.push({ title: line.slice(3).trim(), items: [] });
      last = null;
    } else if (line.startsWith("# ")) form.title = line.slice(2).trim();
    else if (line.startsWith("?")) {
      const m = /^\?\s*(.+?)(\*)?\s*(?:\[([^\]]+)\])?$/.exec(line);
      if (!m) return problem("a question needs some words after the ?");
      const type = (m[3] ?? "text").trim().toLowerCase();
      const range = /^players (\d+) to (\d+)$/.exec(type);
      if (!range && !(type in QUESTION_TYPES)) return problem(`there's no question type called [${m[3]}]`);
      if (questions.has(m[1])) return problem(`"${m[1]}" is asked twice`);
      last = {
        kind: "question",
        label: m[1],
        type: range ? "players" : (type as QuestionType),
        required: !!m[2],
        hint: null,
        choices: [],
        when: null,
        players: range && { min: Number(range[1]), max: Number(range[2]) },
      };
      questions.set(last.label, last);
      if (!form.sections.length) form.sections.push({ title: "", items: [] });
      form.sections.at(-1)!.items.push(last);
    } else if (line.startsWith("- ") && last) last.choices.push(readChoice(line.slice(2).trim()));
    else if (line.startsWith("> ") && last) last.hint = line.slice(2).trim();
    else if (/^only if:/i.test(line) && last) {
      const m = /^only if:\s*(.+?) is (.+)$/i.exec(line);
      const about = m && questions.get(m[1]);
      if (!about) return problem("Only if has to name a question above it, like: Only if: Shirts is Yes");
      last.when = { question: m[1], answer: m[2] };
    } else {
      const setting = /^([a-z]+):\s*(.+)$/i.exec(line);
      const name = setting?.[1].toLowerCase() as Setting | undefined;
      if (!form.sections.length && name && SETTINGS.includes(name)) {
        if (name === "price" && !readPrice(setting![2]))
          problem("the price should look like $400, $60 per player, or $350 until August 1, then $400");
        form.settings[name] = setting![2];
      } else if (form.sections.length) {
        form.sections.at(-1)!.items.push({ kind: "text", text: line });
        last = null;
      } else form.intro.push(line);
    }
  });
  if (!form.title) form.problems.push("Give the form a title on its first line, like: # Fall sign-up");
  for (const q of questions.values()) {
    if (["pick one", "pick any", "dropdown"].includes(q.type) && q.choices.length < 2)
      form.problems.push(`"${q.label}" needs at least two choices, each on its own line starting with -`);
    const about = q.when && questions.get(q.when.question);
    if (about?.choices.length && !about.choices.some((c) => c.label === q.when!.answer))
      form.problems.push(`"${q.label}" waits for "${q.when!.answer}", which isn't one of the choices in "${about.label}"`);
  }
  return form;
}

export type Answers = Record<string, string | string[] | number>;

/** Whether a question is asked, given the answers so far. A question that waits on a hidden one is hidden too. */
export function isAsked(form: RegistrationForm, q: Question, answers: Answers): boolean {
  if (!q.when) return true;
  const about = form.sections.flatMap((s) => s.items).find((x): x is Question => x.kind === "question" && x.label === q.when!.question);
  if (!about || !isAsked(form, about, answers)) return false;
  const given = answers[about.label];
  return Array.isArray(given) ? given.includes(q.when.answer) : given === q.when.answer;
}

/** The price, then each choice that changes it. */
export function priceLines(form: RegistrationForm, answers: Answers): { label: string; amount: number }[] {
  const price = readPrice(form.settings.price);
  const asked = form.sections.flatMap((s) => s.items).filter((x): x is Question => x.kind === "question" && isAsked(form, x, answers));
  const roster = asked.find((q) => q.type === "players");
  const count = roster ? Number(answers[roster.label] ?? roster.players!.min) : 1;
  return [
    ...(price
      ? [
          {
            label: price.perPlayer && roster ? `${count} players at $${price.now}` : "Sign-up",
            amount: price.now * (price.perPlayer ? count : 1),
          },
        ]
      : []),
    ...asked.flatMap((q) =>
      q.choices.filter((c) => c.adds && [answers[q.label]].flat().includes(c.label)).map((c) => ({ label: c.label, amount: c.adds })),
    ),
  ];
}
