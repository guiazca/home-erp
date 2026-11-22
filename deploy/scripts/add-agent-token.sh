#!/usr/bin/env bash
# Acrescenta BACKUP_AGENT_TOKEN a um .env existente (instalações anteriores à
# 0.2.0). Não altera nenhuma outra variável; recusa-se se o token já existir.
#   ./scripts/add-agent-token.sh [caminho/.env]
set -euo pipefail
OUT="${1:-$(dirname "$0")/../.env}"
[[ -f "$OUT" ]] || { echo "Ficheiro inexistente: $OUT" >&2; exit 1; }
if grep -q '^BACKUP_AGENT_TOKEN=' "$OUT"; then echo "BACKUP_AGENT_TOKEN já existe em $OUT; nada a fazer."; exit 0; fi
umask 077
printf '\nBACKUP_AGENT_TOKEN=%s\n' "$(openssl rand -hex 32)" >> "$OUT"
echo "BACKUP_AGENT_TOKEN acrescentado a $OUT."
