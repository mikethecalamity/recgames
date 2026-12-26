// Runs before every Supabase execute_sql (.claude/settings.json). One plain lookup goes ahead without asking Mike; everything else asks
// (Mike, Dec 26). Lookups run in a read-only transaction, so Postgres refuses any change. If this fails, the call is blocked.
import { readFileSync } from "node:fs";

const PROJECT = "uxrsjlkfynxonbgpmfwv";
// Words that may come before "(": SQL itself, and functions that only compute. Any other function asks
const CALLS = new Set(
  `select from where and or not in any all some exists as on by over filter within group using values when then else case join lateral with
  explain analyze buffers costs timing distinct union intersect except having limit partition materialized interval numeric varchar cast
  count sum avg min max round abs ceil floor greatest least coalesce nullif length lower upper left right trim replace regexp_replace split_part
  concat concat_ws string_agg array_agg json_agg jsonb_agg json_build_object jsonb_build_object unnest array_length cardinality now date_trunc
  extract to_char age row_number rank dense_rank lag lead first_value last_value format_type pg_get_functiondef pg_get_constraintdef
  pg_get_indexdef pg_total_relation_size pg_relation_size pg_size_pretty`.split(/\s+/),
);
// Private, whoever asks for it by name. A new table with contact info, links or codes belongs here
const PRIVATE =
  /contact|email|phone|secret|token|password|vault|invites|access_links|site_admin|league_creators|address_requests|activity_log|score_disputes|_sends|field_values|\bauth\b|\bstorage\b|\bcron\b|\bnet\b/i;
// Postgres' own tables show settings, passwords and samples of rows, but for these
const CATALOG =
  /\bpg_(?!stat_statements\b|stat_user_tables\b|stat_user_indexes\b|policies\b|proc\b|indexes\b|class\b|namespace\b|constraint\b|get_|total_|relation_|size_)/i;

function plainLookup({ project_id, query }) {
  if (project_id !== PROJECT || !/^(select|with|explain)\b/i.test(query)) return false;
  // A second statement could end the transaction; comments, quoted names and escapes could hide one, or a function
  if (/[;"\\$]|--|\/\*|[^\x20-\x7e\s]/.test(query)) return false;
  if (PRIVATE.test(query) || CATALOG.test(query)) return false;
  return [...query.matchAll(/(\w+)\s*\(/g)].every(([, word]) => CALLS.has(word.toLowerCase()));
}

const { tool_input: input } = JSON.parse(readFileSync(0, "utf8"));
const query = String(input.query ?? "")
  .trim()
  .replace(/;$/, "");
const ok = plainLookup({ ...input, query });
console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: ok ? "allow" : "ask",
      permissionDecisionReason: ok ? "One plain lookup, read-only" : "Not a plain lookup: it may change something or show private info",
      ...(ok && {
        updatedInput: { ...input, query: `begin transaction read only;\nset local statement_timeout = '10s';\n${query};\nrollback;` },
      }),
    },
  }),
);
