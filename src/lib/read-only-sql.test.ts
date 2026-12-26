import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

const run = (query: unknown) => {
  const input = JSON.stringify({ tool_name: "mcp__Supabase__execute_sql", tool_input: { project_id: "p1", query } });
  const out = execFileSync("node", [".claude/hooks/read-only-sql.mjs"], { input, encoding: "utf8" });
  return out ? JSON.parse(out).hookSpecificOutput : null;
};

it("lets one lookup go ahead, in a read-only transaction", () => {
  const r = run(" select count(*) from matches; ");
  expect(r.permissionDecision).toBe("allow");
  expect(r.updatedInput).toEqual({ project_id: "p1", query: "begin transaction read only;\nselect count(*) from matches;\nrollback;" });
  expect(run("with t as (select 1) select * from t")).not.toBeNull();
  expect(run("explain analyze select 1")).not.toBeNull();
});

it.each([
  "update teams set name = 'x'",
  "delete from teams",
  "drop table teams",
  "select 1; delete from teams",
  "select 1; commit; delete from teams;",
  "select 1 /* ; */",
  "select 1 -- x",
  "select * from player_contacts",
  "select * from auth.users",
  "select decrypted_secret from vault.decrypted_secrets",
  "select net.http_post('https://example.com')",
  "select pg_terminate_backend(1)",
  "",
  undefined,
])("asks as usual: %s", (query) => expect(run(query)).toBeNull());
