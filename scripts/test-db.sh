#!/usr/bin/env bash
# Runs every migration and the SQL tests against a throwaway local Postgres.
set -eo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | tail -1)}"
DATA="$(mktemp -d)"; PORT="${PGPORT_TEST:-54329}"
if [ "$(id -u)" = "0" ]; then RUN="su postgres -c"; chown postgres "$DATA"; else RUN="bash -c"; fi
cleanup() { $RUN "$PGBIN/pg_ctl -D $DATA stop -m fast" >/dev/null 2>&1 || true; rm -rf "$DATA"; }
trap cleanup EXIT
$RUN "$PGBIN/initdb -D $DATA -U postgres -A trust >/dev/null"
$RUN "$PGBIN/pg_ctl -D $DATA -o '-p $PORT -k /tmp' -l $DATA/log start -w >/dev/null"
PSQL=(psql -h /tmp -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -c "create database bisma_test"
"${PSQL[@]}" -d bisma_test -f "$ROOT/supabase/tests/00_supabase_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "migrate: $(basename "$f")"; "${PSQL[@]}" -d bisma_test -o /dev/null -f "$f" 2>&1 | sed "s/^psql:[^ ]* NOTICE:  /  /"; done
for f in "$ROOT"/supabase/tests/0[1-9]*.sql "$ROOT"/supabase/tests/[1-9]*.sql; do echo "test:    $(basename "$f")"; "${PSQL[@]}" -d bisma_test -o /dev/null -f "$f" 2>&1 | sed "s/^psql:[^ ]* NOTICE:  /  /"; done
echo "ALL DATABASE TESTS PASSED"
