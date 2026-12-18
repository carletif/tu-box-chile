#!/usr/bin/env bash
# Levanta un Postgres temporal, aplica stub de Supabase + migraciones + pruebas SQL.
# Requiere binarios de PostgreSQL 15+ (initdb, pg_ctl, psql). No toca ninguna base existente.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PORT="${PGPORT_TEST:-54329}"
TMP="$(mktemp -d)"
RUNAS=()
if [ "$(id -u)" = "0" ]; then RUNAS=(runuser -u postgres --); chown postgres "$TMP"; chmod 755 "$ROOT" || true; fi
cleanup() { "${RUNAS[@]}" "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
"${RUNAS[@]}" "$PGBIN/initdb" -D "$TMP/data" -U postgres --auth=trust >/dev/null
"${RUNAS[@]}" "$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
PSQL=("${RUNAS[@]}" "$PGBIN/psql" -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -t -A)
cat "$ROOT/tests/sql/00_supabase_stub.sql" | "${PSQL[@]}"
for f in "$ROOT"/supabase/migrations/*.sql; do echo "→ migración $(basename "$f")"; cat "$f" | "${PSQL[@]}"; done
if [ "${1:-}" = "--seed" ]; then cat "$ROOT/supabase/seed.sql" | "${PSQL[@]}"; echo "→ seed aplicado"; fi
for t in "$ROOT"/tests/sql/[1-9]*.sql; do
  echo "→ pruebas $(basename "$t")"
  cat "$t" | "${PSQL[@]}" 2>&1 | grep -E 'OK|FALLO|ERROR|PASARON|DETAIL|CONTEXT|LINE' | sed 's/^psql:<stdin>:[0-9]*: //'
done
