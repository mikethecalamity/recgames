const ENDING: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };
const rules = new Intl.PluralRules("en-US", { type: "ordinal" });

/** 1 → "1st" */
export const ordinal = (n: number) => `${n}${ENDING[rules.select(n)] ?? "th"}`;
