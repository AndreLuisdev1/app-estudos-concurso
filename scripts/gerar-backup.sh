#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${SUPABASE_DB_URL:?Configure a conexão do banco.}"
: "${BACKUP_AGE_DESTINATARIO:?Configure a chave pública do age.}"
saida="${1:?Informe o caminho do arquivo cifrado.}"
temporario=$(mktemp -d)
trap 'rm -rf -- "$temporario"' EXIT

dump() {
  if ! npx --yes supabase@3.4.0 db dump --remote="$SUPABASE_DB_URL" "$@" >"$temporario/dump.log" 2>&1; then
    echo 'Falha no dump do Supabase. Confira a conexão e as permissões do banco.' >&2
    return 1
  fi
}

dump --schema public,private --file "$temporario/esquema.sql"
dump --schema public,private,auth --data-only --use-copy --file "$temporario/dados.sql" \
  --exclude auth.schema_migrations --exclude auth.audit_log_entries \
  --exclude auth.sessions --exclude auth.refresh_tokens --exclude auth.one_time_tokens \
  --exclude auth.flow_state --exclude auth.mfa_amr_claims --exclude auth.mfa_challenges \
  --exclude auth.saml_relay_states
test -s "$temporario/esquema.sql"
test -s "$temporario/dados.sql"

tar -czf - -C "$temporario" esquema.sql dados.sql \
  | age -r "$BACKUP_AGE_DESTINATARIO" -o "$temporario/backup.age"
mv -- "$temporario/backup.age" "$saida"
