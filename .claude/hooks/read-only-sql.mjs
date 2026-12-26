// Runs before every Supabase execute_sql (.claude/settings.json). One plain lookup goes ahead without asking Mike, inside a read-only
// transaction, so Postgres refuses any change it hides. Anything else gets no answer here, and asks as usual (Mike, Dec 26).
import { readFileSync } from "node:fs";

// Private, or able to do harm without changing a row
const ASK =
  /vault|secret|token|password|contact|email|phone|\bauth\b|pg_(read|ls|stat_file|sleep|terminate|cancel|reload|advisory|try_adv)|\blo_|dblink|\bhttp|\bnet\b|\bcron\b/i;

const { tool_input: input } = JSON.parse(readFileSync(0, "utf8"));
const query = String(input?.query ?? "")
  .trim()
  .replace(/;$/, "");
// A second statement could end the read-only transaction, so any other semicolon asks; so does a comment, which could hide one's end
if (/^(select|with|explain)\b/i.test(query) && !/;|--|\/\*/.test(query) && !ASK.test(query)) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "allow",
        permissionDecisionReason: "One read, in a read-only transaction",
        updatedInput: { ...input, query: `begin transaction read only;\n${query};\nrollback;` },
      },
    }),
  );
}
