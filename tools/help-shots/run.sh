#!/usr/bin/env bash
# Retakes every picture of /help/admin: the real app on a throwaway local database with a made-up league. About a minute.
# Needs Postgres 15+, Playwright, and Python with Pillow. Nothing here touches Supabase.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
tmp="$(mktemp -d)"; pids=(); as=()
[ "$(id -u)" = 0 ] && { chown postgres "$tmp"; as=(runuser -u postgres --); }
cleanup() { pkill -P "$(IFS=,; echo "${pids[*]}")" 2>/dev/null || true; kill "${pids[@]}" 2>/dev/null || true; (cd / && "${as[@]}" "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1) || true; rm -rf "${tmp:?}"; }
trap cleanup EXIT
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"

(cd / && "${as[@]}" "$bin/initdb" -D "$tmp/data" -U postgres --auth=trust >/dev/null
  "${as[@]}" "$bin/pg_ctl" -D "$tmp/data" -o "-p 54401 -k $tmp -c listen_addresses=127.0.0.1" -l "$tmp/log" -w start >/dev/null)
sql=(psql -h 127.0.0.1 -p 54401 -U postgres -d postgres -X -q -v ON_ERROR_STOP=1)
"${sql[@]}" -f "$root/supabase/test/supabase-stub.sql"
for f in "$root"/supabase/migrations/*.sql; do "${sql[@]}" -f "$f" >/dev/null 2>&1; done
python3 "$here/seed.py" | "${sql[@]}" >/dev/null
"${sql[@]}" -f "$here/more.sql" >/dev/null
team="$("${sql[@]}" -Atc "select id from teams where name = 'Net Gains'")"

mkdir "$tmp/work" && cd "$tmp/work"
curl -sSL -o pgrst.tar.xz https://github.com/PostgREST/postgrest/releases/download/v13.0.7/postgrest-v13.0.7-linux-static-x86-64.tar.xz
echo "4153f81ccc40e7b735edc89cd84b49da25ba27eb37d57c7f6a82c9005a0b762b  pgrst.tar.xz" | sha256sum -c --quiet
tar xf pgrst.tar.xz
PGRST_DB_URI="postgres://authenticator@127.0.0.1:54401/postgres" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_SERVER_HOST=127.0.0.1 \
  PGRST_SERVER_PORT=9987 PGRST_JWT_SECRET=local-only-secret-local-only-secret-1234 ./postgrest >pgrst.log 2>&1 & pids+=($!)
node "$here/gate.mjs" >gate.log 2>&1 & pids+=($!)
cd "$root"
# Empty, so a real .env.local can't send anything
RESEND_API_KEY= TWILIO_ACCOUNT_SID= TWILIO_AUTH_TOKEN= TWILIO_MESSAGING_SERVICE_SID= SITE_URL= SITE_ADMIN_EMAILS= SCORECARDS_SECRET= NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SUPABASE_URL=http://localhost:9986 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=dummy SUPABASE_SECRET_KEY=secret \
  node node_modules/next/dist/bin/next dev -p 3112 >"$tmp/work/dev.log" 2>&1 & pids+=($!)
sleep 5
# `run.sh serve`: leave it running to look around, or to test against a real database. Ctrl+C stops it.
if [ "${1:-}" = serve ]; then
  echo "http://localhost:3112/auth/confirm?token_hash=x&type=email&next=http://localhost:3112/sandbar/admin  (database: port 54401, errors: $tmp/work/gate.log)"
  wait
fi
mkdir "$tmp/work/shots"
node "$here/shoot.mjs" "$tmp/work/shots" "$team"
python3 - "$tmp/work/shots" "$root" <<'PY'
import glob, os, re, sys
from PIL import Image
shots, root = sys.argv[1:]
heights = {}
for f in sorted(glob.glob(shots + "/*.png")):
    name = os.path.basename(f)[:-4]
    image = Image.open(f).convert("RGB")
    image.save(f"{root}/public/help/admin/{name}.webp", quality=72, method=6)
    heights[name.rsplit("-", 1)[0]] = image.height // 2
path = root + "/src/lib/admin-guide.ts"
guide = open(path).read()
sizes = "".join(f'  "{k}": {v},\n' for k, v in heights.items())
open(path, "w").write(re.sub(r"export const SHOTS = \{.*?\} as const;", lambda _: "export const SHOTS = {\n" + sizes + "} as const;", guide, flags=re.S))
print(len(heights), "screens")
PY
npx prettier --print-width 140 --write "$root/src/lib/admin-guide.ts" >/dev/null
