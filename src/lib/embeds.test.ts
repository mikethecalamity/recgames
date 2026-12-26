import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/**
 * Reading one table through another only works when a foreign key links them. Without one the whole query fails, and a page that
 * ignores the error shows nothing: a player's seasons were "—" for everyone (Dec 26).
 */
it("reads only tables that are linked in the database", () => {
  const links = new Set<string>();
  for (const f of globSync("supabase/migrations/*.sql")) {
    const sql = readFileSync(f, "utf8").replace(/--.*/g, "");
    for (const [, table, rest] of sql.matchAll(/(?:create|alter) table\s+(?:if not exists\s+)?(?:only\s+)?(?:public\.)?(\w+)([^;]*);/gi))
      for (const [, to] of rest.matchAll(/references\s+(?:public\.)?(\w+)/gi)) links.add(`${table}>${to}`).add(`${to}>${table}`);
  }
  const wrong: string[] = [];
  let seen = 0;
  for (const f of globSync("src/**/*.{ts,tsx}"))
    for (const [, table, , select] of readFileSync(f, "utf8").matchAll(/\.from\("(\w+)"\)\s*\.select\(\s*(["`])([\s\S]*?)\2/g)) {
      const inside = [table];
      for (const [part, name] of select.matchAll(/(\w+)(?:!\w+)*\(|\)/g)) {
        if (part === ")") inside.pop();
        else {
          if (name !== "count" && !links.has(`${inside.at(-1)}>${name}`)) wrong.push(`${f}: ${inside.at(-1)} has no link to ${name}`);
          inside.push(name);
          seen++;
        }
      }
    }
  expect(seen).toBeGreaterThan(50);
  expect(wrong).toEqual([]);
});
