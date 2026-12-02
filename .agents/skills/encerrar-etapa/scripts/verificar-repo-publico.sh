#!/usr/bin/env bash
# Confere, antes de commitar, se algo que não pode ir a um repositório público entrou na árvore de trabalho.
# Olha os arquivos versionados e os novos que o .gitignore não esconde. Sai com 1 se achar algo.
# Linha com a marca "verificar-ok" é ignorada (use só para valor público e fictício, com o motivo no comentário).
# Uso, na raiz do repositório: bash .agents/skills/encerrar-etapa/scripts/verificar-repo-publico.sh
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 2
falhou=0
falha() { echo "ACHADO: $*"; falhou=1; }

arquivos=$(git ls-files --cached --others --exclude-standard)

# 1. Tipos de arquivo que nunca entram
while IFS= read -r f; do
  [ -f "$f" ] || continue
  case "$f" in
    *.pdf|*.PDF|*.dump|*.sql.gz|*.pem|*.key|*.p12|*.age|*.env|.env|.env.*|*/.env|*/.env.*|backups/*|*/backups/*)
      case "$f" in .env.example|*/.env.example) ;; *) falha "arquivo proibido no repositório: $f" ;; esac ;;
  esac
done <<< "$arquivos"

# 2. Padrões de segredo no conteúdo (texto)
padroes='AIza[0-9A-Za-z_-]{35}|gsk_[A-Za-z0-9]{20,}|nvapi-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{24,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AGE-SECRET-KEY-[A-Z0-9]+|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}|sbp_[a-f0-9]{30,}|sb_secret_[A-Za-z0-9_-]{20,}'
while IFS= read -r f; do
  [ -f "$f" ] || continue
  case "$f" in *.png|*.jpg|*.jpeg|*.webp|*.ico|*.woff|*.woff2|*.lock|package-lock.json|*/verificar-repo-publico.sh) continue ;; esac
  grep -Iq . "$f" 2>/dev/null || continue
  while IFS= read -r achado; do
    [ -n "$achado" ] && falha "possível segredo em $achado"
  done < <(grep -InE "$padroes" "$f" 2>/dev/null | grep -v "verificar-ok" | cut -c1-160 | sed "s#^#$f:#")
done <<< "$arquivos"

# 3. .gitignore protege o essencial
for item in '.env' '*.pdf' 'backups/' '*.dump'; do
  grep -qxF "$item" .gitignore 2>/dev/null || grep -qxF "${item%/}" .gitignore 2>/dev/null || falha ".gitignore sem a linha: $item"
done

# 4. Scanner dedicado, se existir na máquina (o CI também roda o gitleaks)
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks detect --no-banner --redact >/dev/null 2>&1 || falha "gitleaks encontrou algo (rode: gitleaks detect --redact -v)"
else
  echo "aviso: gitleaks não instalado aqui; o CI roda."
fi

[ "$falhou" -eq 0 ] && echo "ok: nada proibido encontrado (conferência básica; não substitui o gitleaks do CI)."
exit "$falhou"
