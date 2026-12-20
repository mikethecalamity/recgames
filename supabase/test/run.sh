#!/usr/bin/env bash
# Applies every migration to a throwaway local Postgres and runs the SQL tests in supabase/test/*.test.sql.
# Needs Postgres 15+ binaries (initdb, pg_ctl, psql). Usage: npm run db:test
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
bin="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$bin/initdb" ] || bin="$(dirname "$(command -v initdb)")"
tmp="$(mktemp -d)"
port="${PG_TEST_PORT:-54329}"
as=()
if [ "$(id -u)" = 0 ]; then
  chown postgres "$tmp"
  as=(runuser -u postgres --)
fi
cleanup() { "${as[@]}" "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT

"${as[@]}" "$bin/initdb" -D "$tmp/data" -U postgres --auth=trust >/dev/null
"${as[@]}" "$bin/pg_ctl" -D "$tmp/data" -o "-p $port -k $tmp -c listen_addresses=''" -l "$tmp/log" -w start >/dev/null
psql=("${as[@]}" "$bin/psql" -h "$tmp" -p "$port" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)

"${psql[@]}" -f "$here/supabase-stub.sql"
for f in "$root"/supabase/migrations/*.sql; do
  echo "migrate $(basename "$f")"
  "${psql[@]}" -f "$f"
done
status=0
for t in "$here"/*.test.sql; do
  echo "test    $(basename "$t")"
  "${psql[@]}" -o /dev/null -f "$t" || status=1
done
[ $status = 0 ] && echo "db tests passed" || echo "db tests FAILED"
exit $status
