import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("uses the outline icons, not emoji", () => {
  // WithIcons draws 🏆 and 🔗 found in text, so strings may carry those two. The rest are plain one-color characters
  const plain = /[\d#*★☆✓✕✎↗↔©®™]/gu;
  const emoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
  const alone = /(^|>)\s*(🏆|🔗)\s*(<|$)/u;
  const found = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.(test|testdata)\./.test(f))
    .flatMap((f) =>
      readFileSync(`src/${f}`, "utf8")
        .split("\n")
        .filter(
          (line) =>
            !/^\s*(\*|\/\/|\/\*|\{\/\*)/.test(line) && (alone.test(line) || emoji.test(line.replace(plain, "").replace(/🏆|🔗/gu, ""))),
        )
        .map((line) => `${f}: ${line.trim()}`),
    );
  expect(found).toEqual([]);
});
