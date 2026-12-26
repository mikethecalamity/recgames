import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("uses the outline icons, not emoji", () => {
  // WithIcons draws 🏆 and 🔗, so text may carry those two; ★ ☆ ✓ ✕ ✎ are plain one-color characters
  const emoji = /[\u{1F300}-\u{1FAFF}⏩-⏺▶◀☀-☄☎-♿⚐-⛿✂✅✈-✍❌-❗❤➕-➗]/u;
  const found = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.(test|testdata)\./.test(f))
    .flatMap((f) =>
      readFileSync(`src/${f}`, "utf8")
        .split("\n")
        .filter((line) => !/^\s*(\*|\/\/|\/\*|\{\/\*)/.test(line) && emoji.test(line.replace(/🏆|🔗/gu, "")))
        .map((line) => `${f}: ${line.trim()}`),
    );
  expect(found).toEqual([]);
});
