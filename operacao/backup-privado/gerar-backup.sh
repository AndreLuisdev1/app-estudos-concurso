#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${SUPABASE_DB_URL:?Configure a conexão do banco.}"
: "${BACKUP_AGE_DESTINATARIO:?Configure a chave pública do age.}"
saida="${1:?Informe o caminho do arquivo cifrado.}"
temporario=$(mktemp -d)
trap 'rm -rf -- "$temporario"' EXIT

dump() {
  npx --yes supabase@3.4.0 db dump --remote="$SUPABASE_DB_URL" "$@"
}

dump --schema public --file "$temporario/esquema.sql" >/dev/null
dump --schema public,auth --data-only --use-copy --file "$temporario/dados.sql" \
  --exclude auth.schema_migrations --exclude auth.audit_log_entries \
  --exclude auth.sessions --exclude auth.refresh_tokens --exclude auth.one_time_tokens \
  --exclude auth.flow_state --exclude auth.mfa_amr_claims --exclude auth.mfa_challenges \
  --exclude auth.saml_relay_states >/dev/null
test -s "$temporario/esquema.sql"
test -s "$temporario/dados.sql"

tar -czf - -C "$temporario" esquema.sql dados.sql \
  | age -r "$BACKUP_AGE_DESTINATARIO" -o "$temporario/backup.age"
mv -- "$temporario/backup.age" "$saida"
