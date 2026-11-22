#!/usr/bin/env bash
# Instalações anteriores à 0.2.0: prepara os segredos do serviço de backup.
#   - acrescenta BACKUP_AGENT_TOKEN ao .env da API (se faltar);
#   - cria o ficheiro PRÓPRIO do serviço (.env.backup-agent) só com POSTGRES_USER,
#     POSTGRES_DB, POSTGRES_PASSWORD e BACKUP_AGENT_TOKEN.
# Não altera nenhuma outra variável e recusa-se a sobrescrever o ficheiro do serviço.
#   ./scripts/add-agent-token.sh [caminho/.env] [caminho/.env.backup-agent]
set -euo pipefail
OUT="${1:-$(dirname "$0")/../.env}"
AGENT_OUT="${2:-$(dirname "$OUT")/.env.backup-agent}"
[[ -f "$OUT" ]] || { echo "Ficheiro inexistente: $OUT" >&2; exit 1; }
[[ ! -e "$AGENT_OUT" ]] || { echo "Recusado: $AGENT_OUT já existe." >&2; exit 1; }
umask 077
if ! grep -q '^BACKUP_AGENT_TOKEN=' "$OUT"; then
  printf '\nBACKUP_AGENT_TOKEN=%s\n' "$(openssl rand -hex 32)" >> "$OUT"
  echo "BACKUP_AGENT_TOKEN acrescentado a $OUT."
fi
get() { grep -m1 "^$1=" "$OUT" | cut -d= -f2-; }
for k in POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD BACKUP_AGENT_TOKEN; do
  [[ -n "$(get "$k")" ]] || { echo "Falta $k em $OUT." >&2; exit 1; }
done
{ for k in POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD BACKUP_AGENT_TOKEN; do echo "$k=$(get "$k")"; done; } > "$AGENT_OUT"
chmod 600 "$AGENT_OUT"
echo "Criado $AGENT_OUT (0600)."
