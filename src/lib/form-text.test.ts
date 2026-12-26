import { describe, expect, it } from "vitest";
import { isAsked, priceLines, QUESTION_TYPES, readForm, readPrice, type Question } from "./form-text";
import { agentMarkdown, SECTIONS } from "./registration-guide";

const examples = SECTIONS.flatMap((s) =>
  s.blocks.flatMap((b) => (typeof b === "object" && "form" in b ? [{ title: s.title, form: b.form }] : [])),
);
const questions = (source: string) => readForm(source).sections.flatMap((s) => s.items.filter((x): x is Question => x.kind === "question"));

describe("the registration guide", () => {
  it.each(examples)("$title: its form has no problems", ({ form }) => {
    expect(readForm(form).problems).toEqual([]);
    expect(questions(form).length).toBeGreaterThan(1);
  });
  it("shows every kind of question, and tells an agent everything, starting with that it isn't live", () => {
    const used = new Set(examples.flatMap((e) => questions(e.form).map((q) => q.type)));
    expect([...Object.keys(QUESTION_TYPES), "players"].filter((t) => !used.has(t as Question["type"]) && t !== "team color")).toEqual([]);
    const md = agentMarkdown();
    expect(md.slice(0, 200)).toContain("coming soon");
    for (const s of SECTIONS) expect(md).toContain(`## ${s.title}`);
    for (const e of examples) expect(md).toContain(e.form);
  });
});

describe("a form's text", () => {
  it("reads settings, sections, choices, notes and conditions", () => {
    const f = readForm(
      "# Fall\nHello\nPrice: $400\n## Team\nNote: read this\n? Shirts* [pick one]\n- No\n- Yes +$120\n? Size\n> Small runs big\nOnly if: Shirts is Yes",
    );
    expect(f).toMatchObject({ title: "Fall", intro: ["Hello"], settings: { price: "$400" }, problems: [] });
    expect(f.sections[0].items).toMatchObject([
      { kind: "text", text: "Note: read this" },
      {
        label: "Shirts",
        required: true,
        choices: [
          { label: "No", adds: 0 },
          { label: "Yes", adds: 120 },
        ],
      },
      { label: "Size", type: "text", required: false, hint: "Small runs big", when: { question: "Shirts", answer: "Yes" } },
    ]);
  });
  it("says what's wrong, and on which line", () => {
    const p = readForm("## A\n? Color [colour]\n? Pick [pick one]\n- One\n? Twice\n? Twice\n? Why\nOnly if: Nothing is Yes").problems;
    expect(p.join("\n")).toMatch(
      /Line 2: .*\[colour\][^]*Line 6: "Twice" is asked twice[^]*Line 8: Only if[^]*title[^]*"Pick" needs at least two/,
    );
    expect(readForm("# F\nPrice: 400 bucks\n## A\n? Q [pick one]\n- A\n- B\n? R\nOnly if: Q is C").problems).toHaveLength(2);
  });
  it("adds up the price, and leaves out choices nobody is asked about", () => {
    const f = readForm(
      "# F\nPrice: $45 per player\n## A\n? Players [players 8 to 14]\n? Shirts [yes or no]\n? Kind [pick one]\n- Plain +$10\n- Nice +$20\nOnly if: Shirts is Yes\n? Back [pick one]\n- No\n- Yes -$50",
    );
    const total = (a: Parameters<typeof priceLines>[1]) => priceLines(f, a).reduce((n, l) => n + l.amount, 0);
    expect(total({})).toBe(360);
    expect(total({ Players: 10, Back: "Yes" })).toBe(400);
    expect(total({ Shirts: "Yes", Kind: "Nice" })).toBe(380);
    expect(total({ Shirts: "No", Kind: "Nice" })).toBe(360);
    expect(isAsked(f, f.sections[0].items[2] as Question, { Shirts: "Yes" })).toBe(true);
    expect(readPrice("$350 until August 15, then $400")).toMatchObject({ now: 350, until: "August 15", later: 400 });
  });
});
