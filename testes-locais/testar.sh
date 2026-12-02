#!/bin/sh
# Roda pgTAP e cron sobre o banco migrado, sem seed.
set -eu
cd "$(dirname "$0")"

if [ "${1:-}" = --supabase-local ]; then
  # A suíte também roda com o stub. No Supabase, a fila real cumpre o mesmo papel.
  psql -U supabase_admin -X -v ON_ERROR_STOP=1 -q -c 'create view net.chamadas as select id from net.http_request_queue; grant select on net.chamadas to postgres'
  trap "psql -U supabase_admin -X -v ON_ERROR_STOP=1 -q -c 'drop view net.chamadas'" EXIT
  psql -X -v ON_ERROR_STOP=1 -q -c 'create extension if not exists pgtap with schema extensions'
else
  # Use uma instância local dedicada. Papéis do stub pertencem ao cluster.
  export PGHOST="${PGHOST:-/var/run/postgresql}"
  case "$PGHOST" in
    /*) ;;
    *) echo "O teste sem Docker requer um socket Unix local." >&2; exit 1 ;;
  esac
  unset PGHOSTADDR
  export PGDATABASE="estudos_teste_$(date +%s)_$$"
  createdb --maintenance-db=postgres "$PGDATABASE"
  trap 'dropdb --maintenance-db=postgres "$PGDATABASE"' EXIT
  psql -X -v ON_ERROR_STOP=1 -q -f 00_stub_supabase.sql
  for migracao in ../supabase/migrations/*.sql; do
    # O stub fornece as interfaces de cron e pg_net sem os workers.
    sed '/^create extension if not exists pg_cron;[[:space:]]*$/d; /^create extension if not exists pg_net;[[:space:]]*$/d' "$migracao" |
      psql -X -v ON_ERROR_STOP=1 -q -c 'set role postgres' -f -
  done
fi

psql -X -v ON_ERROR_STOP=1 -q -f cron-vazio.sql
for fuso in UTC Pacific/Kiritimati; do
  echo "### Fuso da sessão: $fuso"
  test "$(PGTZ="$fuso" psql -X -Atc 'show timezone')" = "$fuso"
  PGTZ="$fuso" pg_prove ../supabase/tests/*.sql
done
psql -X -v ON_ERROR_STOP=1 -q -f cron-com-material.sql
