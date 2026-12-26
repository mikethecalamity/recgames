import { describe, expect, it } from "vitest";
import {
  isAsked,
  paysLater,
  priceLines,
  QUESTION_TYPES,
  readForm,
  readPrice,
  SETTING_NAMES,
  type Answers,
  type Question,
} from "./form-text";
import { agentMarkdown, SECTIONS } from "./registration-guide";

const examples = SECTIONS.flatMap((s) =>
  s.blocks.flatMap((b) => (typeof b === "object" && "form" in b && !b.leagues ? [{ title: s.title, form: b.form }] : [])),
);
const questions = (source: string) => readForm(source).sections.flatMap((s) => s.items.filter((x): x is Question => x.kind === "question"));
const problems = (body: string) => readForm(`# F\n${body}`).problems.join("\n");
const rows = (id: string) => SECTIONS.find((s) => s.id === id)!.blocks.flatMap((b) => (typeof b === "object" && "rows" in b ? b.rows : []));

describe("the registration guide", () => {
  it.each(examples)("$title: its form has no problems", ({ form }) => {
    expect(readForm(form).problems).toEqual([]);
    expect(questions(form).length).toBeGreaterThan(1);
  });
  it("lists every setting, and each one it shows is right", () => {
    const shown = rows("settings").map(([code]) => code.slice(1, -1));
    expect(new Set(shown.map((s) => s.split(":")[0].toLowerCase()))).toEqual(new Set(SETTING_NAMES));
    for (const s of shown) expect(problems(`${s}\n## A\n? P [roster 1 to 2]`)).toBe("");
  });
  it("shows every kind of question, and tells an agent everything, starting with that it isn't live", () => {
    const used = new Set(examples.flatMap((e) => questions(e.form).map((q) => q.type)));
    expect([...Object.keys(QUESTION_TYPES), "roster", "players"].filter((t) => !used.has(t as Question["type"]))).toEqual([]);
    const md = agentMarkdown();
    expect(md.slice(0, 200)).toContain("coming soon");
    for (const s of SECTIONS) expect(md).toContain(`## ${s.title}`);
    for (const e of examples) expect(md).toContain(e.form);
  });
});

describe("a form's text", () => {
  it("reads settings, sections, choices, notes and conditions", () => {
    const f = readForm(
      "# Fall\nHello\nPrice: $1,200\n## Team\nNote: read this\n? Shirts * [pick one]\n- No\n- Yes +$1,000.50\n? Size\n> Small runs big\nOnly if: Shirts is Yes",
    );
    expect(f).toMatchObject({ title: "Fall", intro: ["Hello"], settings: { price: "$1,200" }, problems: [] });
    expect(f.sections[0].items).toMatchObject([
      { kind: "text", text: "Note: read this" },
      {
        label: "Shirts",
        required: true,
        choices: [
          { label: "No", adds: 0 },
          { label: "Yes", adds: 1000.5 },
        ],
      },
      { label: "Size", type: "text", required: false, hint: "Small runs big", when: { question: "Shirts", answer: "Yes" } },
    ]);
  });
  it.each([
    ["## A\n? Color [colour]", /Line 3: .*\[colour\]/],
    ["## A\n? C [constructor]", /no question type/],
    ["## A\n? Team name [team name]*", /a question goes/],
    ["## A\n? [email]", /a question goes/],
    ["## A\n? P [roster 9 to 2]", /9 is more than 2/],
    ["## A\n? Pick [pick one]\n- One", /at least two choices/],
    ["## A\n? Twice\n? Twice", /asked twice/],
    ["## A\n? Why\nOnly if: Nothing is Yes", /name a question above/],
    ["## A\n? Me [yes or no]\nOnly if: Me is Yes", /name a question above/],
    ["## A\n? B [yes or no]\n? C\nOnly if: B is yes", /answers to "B" are Yes, No/],
    ["## A\n? B [pick one]\n- X +$7.5\n- Y", /price goes last/],
    ["## A\n? Q [yes or no]\n## B\nOnly if: Q is Maybe\n? R", /"B" waits for "Maybe"/],
    ["Price: $5 per player\n## A\n? Y [yes or no]\n## B\nOnly if: Y is Yes\n? P [roster 1 to 2]", /always asked/],
    ["Pages: two", /Pages should look like/],
    ["Cost: $400", /no setting called Cost/],
    ["Price: $5\nPrice: $6", /set twice/],
    ["# Again", /one title/],
    ["##A", /leave a space/],
    ["### A", /leave a space/],
    ["## A\n? B [pick one]\n-X", /leave a space/],
    ["## A\nHello\n- X", /right under their question/],
    ["## A\nHello\nOnly if: A is B", /right under its question/],
    ["## A\n? B\n> One\n> Two", /one note/],
    ["## A\n? B\n- One\n- Two", /needs a type like/],
    ["## A\n? B [pick one]\n- $5 shirt +$10\n- No", /price goes last/],
    ["Waiver: yes", /Waiver should look like: every player, or captain only/],
    ["Limit: 0 teams", /Limit should look like/],
    ["Opens: Blah 99, 2027 at 99 PM", /Opens should look like/],
    ["Price: $5 until whenever, then $6", /Price should look like/],
    ["Approve: manual\nWaitlist: no", /take out Waitlist: no/],
    ["Price: $5 per player\n## A\n? Y [yes or no]\n? P [roster 1 to 2]\nOnly if: Y is Yes", /always asked/],
    ["Price: $40 until August 1, then $50 per player", /needs a roster/],
    ["Price: 400 bucks", /Price should look like/],
    ["Opens: August 1, 2027 at lunch", /Opens should look like/],
    ["Deposit: 100", /Deposit should look like/],
    ["Approve: maybe", /automatic or manual/],
    ["Price: $5 per player\n## A\n? B", /needs a roster/],
    ["Price: $5\nPrize: $4", /isn't a setting/],
    ["## A\nCode: X $25 off", /goes above the first section/],
  ])("says what's wrong with %j", (body, what) => expect(problems(body)).toMatch(what));
  it("matches a question with 'is' in it, and asks only when its answer fits", () => {
    const f = readForm(
      "# F\n## A\n? Is this what is wanted? [yes or no]\n? Then [yes or no]\nOnly if: Is this what is wanted? is Yes\n? Last\nOnly if: Then is No",
    );
    expect(f.problems).toEqual([]);
    const [, , last] = f.sections[0].items as Question[];
    expect(isAsked(f, last, { "Is this what is wanted?": "Yes", Then: "No" })).toBe(true);
    // Its question was hidden again, so its old answer doesn't count
    expect(isAsked(f, last, { "Is this what is wanted?": "No", Then: "No" })).toBe(false);
  });
  it("shows a whole section only after an answer, with what's in it", () => {
    const f = readForm(
      "# F\nPrice: $10\n## A\n? Returning? [yes or no]\n## Back again\nOnly if: Returning? is Yes\n? Shirt? [pick one]\n- No\n- Yes +$5\n## New here\nOnly if: Returning? is No\n? How did you find us?",
    );
    expect(f.problems).toEqual([]);
    const shirt = f.sections[1].items[0] as Question;
    expect(isAsked(f, shirt, {})).toBe(false);
    expect(isAsked(f, shirt, { "Returning?": "Yes" })).toBe(true);
    expect(priceLines(f, { "Returning?": "No", "Shirt?": "Yes" }).length).toBe(1);
    expect(priceLines(f, { "Returning?": "Yes", "Shirt?": "Yes" }).length).toBe(2);
  });
  it("adds up the price, and leaves out choices nobody is asked about", () => {
    const f = readForm(
      "# F\nPrice: $45 per player\n## A\n? Players [roster 8 to 14]\n? Shirts [yes or no]\n? Kind [pick one]\n- Plain +$10\n- Nice +$20\nOnly if: Shirts is Yes\n? Back [pick one]\n- No\n- Yes -$50",
    );
    const total = (a: Answers) => priceLines(f, a).reduce((n, l) => n + l.amount, 0);
    expect(total({})).toBe(360);
    expect(total({ Players: 10, Back: "Yes" })).toBe(400);
    expect(total({ Shirts: "Yes", Kind: "Nice" })).toBe(380);
    expect(total({ Shirts: "No", Kind: "Nice" })).toBe(360);
    const two = readForm(
      "# F\nPrice: $5 per player\n## A\n? Subs? [yes or no]\n? Subs [roster 2 to 4]\nOnly if: Subs? is Yes\n? Players [roster 6 to 12]",
    );
    expect(priceLines(two, { "Subs?": "Yes", Subs: 2, Players: 10 })[0].amount).toBe(50);
    expect(readPrice("$350 until August 15, then $400")).toMatchObject({ now: 350, until: "August 15", later: 400 });
  });
  it("uses the league's own price, and asks for no money from a team that waits", () => {
    const f = readForm("# F\nPrice: $100\n## A\n? Name");
    const open = { name: "Tuesday", left: 2, price: 350 };
    const full = { name: "Sunday", left: 0, price: 400 };
    expect(priceLines(f, {})).toEqual([{ label: "Sign-up", amount: 100 }]);
    expect(priceLines(f, {}, full)).toEqual([{ label: "Sunday", amount: 400 }]);
    expect([paysLater(f, open), paysLater(f, full), paysLater(readForm("# F\nApprove: manual"), open)]).toEqual([false, true, true]);
  });
});
