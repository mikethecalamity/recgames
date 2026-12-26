import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

const PROJECT = "uxrsjlkfynxonbgpmfwv";
const run = (query: unknown, project_id = PROJECT) => {
  const input = JSON.stringify({ tool_name: "mcp__Supabase__execute_sql", tool_input: { project_id, query } });
  return JSON.parse(execFileSync("node", [".claude/hooks/read-only-sql.mjs"], { input, encoding: "utf8" })).hookSpecificOutput;
};

it("runs one lookup in a read-only transaction", () => {
  const r = run(" select count(*) from matches; ");
  expect(r.permissionDecision).toBe("allow");
  expect(r.updatedInput).toEqual({
    project_id: PROJECT,
    query: "begin transaction read only;\nset local statement_timeout = '10s';\nselect count(*) from matches;\nrollback;",
  });
});

it.each([
  "with t as (select 1 as n) select * from t",
  "explain (analyze, buffers) select * from matches where id in (select id from matches)",
  "select calls, round(mean_exec_time::numeric, 1) from extensions.pg_stat_statements order by total_exec_time desc limit 5",
  "select slug, (select count(*) from matches m where m.event_id = e.id) from events e where slug like 'a%'",
])("goes ahead: %s", (query) => expect(run(query).permissionDecision).toBe("allow"));

it.each([
  "update teams set name = 'x'",
  "drop table teams",
  "select 1; delete from teams",
  "select 1; commit; delete from teams;",
  "select 1 /* x */",
  "select 1 -- x",
  "select * from player_contacts",
  "select * from access_links",
  "select * from org_invites",
  "select * from site_admins",
  "select * from auth.users",
  "select decrypted_secret from vault.decrypted_secrets",
  "select net.http_post('https://example.com')",
  "select pg_terminate_backend(1)",
  'select U&"pg_termin\\0061te_backend"(pid) from x',
  'select "pg_sleep"(100)',
  "select database_to_xml(true, false, '')",
  "select query_to_xml('select * from au'||'th.users', true, false, '')",
  "select * from ts_stat('select 1')",
  "select pg_create_physical_replication_slot('x', true)",
  "select * from pg_stats",
  "select * from pg_stat_activity",
  "select * from pg_authid",
  "select count(*) from generate_series(1, 1000000000000)",
  "select set_config('role', 'x', true)",
  "select auto_archive_seasons(id) from leagues",
  "",
  undefined,
])("asks: %s", (query) => {
  const r = run(query);
  expect(r.permissionDecision).toBe("ask");
  expect(r.updatedInput).toBeUndefined();
});

it("asks about any other project", () => expect(run("select 1", "someotherproject").permissionDecision).toBe("ask"));

it("fails, so the call is blocked, on something it can't read", () => {
  expect(() => execFileSync("node", [".claude/hooks/read-only-sql.mjs"], { input: "nonsense", stdio: "pipe" })).toThrow();
});
