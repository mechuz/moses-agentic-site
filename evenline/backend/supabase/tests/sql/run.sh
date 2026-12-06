#!/usr/bin/env bash
# Applies the migrations + seed to a fresh, throw-away database on a plain Postgres 15+ and runs the
# RLS / rules suite. Usage:
#   PGADMIN_URL=postgres://postgres@localhost:5432/postgres ./supabase/tests/sql/run.sh
# Creates (and drops first!) the database named by TEST_DB (default evenline_test). Never point at production.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"   # .../backend/supabase
admin="${PGADMIN_URL:-postgres://postgres@localhost:5432/postgres}"
db="${TEST_DB:-evenline_test}"
case "$db" in *prod*|postgres) echo "refusing to use database '$db'" >&2; exit 2;; esac
test_url="$(python3 -c 'import sys,urllib.parse as u; p=u.urlparse(sys.argv[1]); print(p._replace(path="/"+sys.argv[2]).geturl())' "$admin" "$db")"

PGOPTIONS="-c client_min_messages=warning" psql "$admin" -v ON_ERROR_STOP=1 -q -c "drop database if exists \"$db\"" -c "create database \"$db\""
run() { PGOPTIONS="-c client_min_messages=warning" psql "$test_url" -v ON_ERROR_STOP=1 -q -f "$1"; }
run "$here/00_plain_postgres_stub.sql"
run "$root/migrations/0001_evenline_core.sql"
run "$root/migrations/0002_care_packs.sql"
run "$root/migrations/0003_channels_and_hardening.sql"
run "$root/seed.sql" > /dev/null
# NOTICE lines carry the per-assertion "ok" output; any failed assertion raises and stops the run.
for f in "$here/10_rls_and_rules.sql" "$here/20_channels_and_hardening.sql"; do
  psql "$test_url" -v ON_ERROR_STOP=1 -q -f "$f" 2>&1 >/dev/null \
    | grep -v "already been granted" | sed 's/^psql:[^ ]* NOTICE:  //'
done
echo "ALL TESTS PASSED"
