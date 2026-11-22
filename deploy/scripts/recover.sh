#!/usr/bin/env bash
# Recuperação INDEPENDENTE da API e do serviço de backup, a partir do anfitrião.
# Lança um contentor descartável a partir da imagem do backup-agent, com os
# mesmos volumes e rede, e corre o restauro completo. Só precisa de Docker e do
# PostgreSQL da stack em execução.
#
#   cd deploy
#   ./scripts/recover.sh <destino> <home-erp-AAAAMMDDTHHMMSSZ> [--skip-safety-backup]
#
# <destino> é o identificador do destino autorizado (ex.: default), tal como
# em BACKUP_DESTINATIONS. É DESTRUTIVO: pede confirmação escrita.
set -euo pipefail
DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="${COMPOSE_PROJECT_NAME:-home-erp}"
DEST="${1:?Uso: recover.sh <destino> <nome-do-backup> [--skip-safety-backup]}"
NAME="${2:?Uso: recover.sh <destino> <nome-do-backup> [--skip-safety-backup]}"
[[ "$DEST" =~ ^[a-z0-9][a-z0-9-]{0,31}$ ]] || { echo "Destino inválido." >&2; exit 1; }
[[ "$NAME" =~ ^home-erp(-prerestore)?-[0-9]{8}T[0-9]{6}Z$ ]] || { echo "Nome de backup inválido." >&2; exit 1; }

echo "Vai SUBSTITUIR a base de dados e os ficheiros do projeto «${PROJECT}» pelo backup $NAME."
echo "O estado atual fica guardado (backup de segurança + cópias .pre-restore)."
read -r -p "Escreva RESTAURAR $NAME para continuar: " answer
[[ "$answer" == "RESTAURAR $NAME" ]] || { echo "Cancelado."; exit 1; }

cd "$DEPLOY_DIR"
# O destino é resolvido DENTRO do contentor a partir da mesma lista autorizada.
exec docker compose -p "$PROJECT" -f compose.prod.yaml run --rm --no-deps --entrypoint bash backup-agent -c '
  set -euo pipefail
  dir=""
  IFS=, read -ra entries <<< "$BACKUP_DESTINATIONS"
  for e in "${entries[@]}"; do [[ "${e%%=*}" == "$0" ]] && dir="${e#*=}"; done
  [[ -n "$dir" ]] || { echo "Destino não autorizado." >&2; exit 1; }
  # Mesmo ambiente com que o serviço corre os scripts (modo direto, sem Docker).
  export HOME_ERP_MODE=direct PGHOST="${POSTGRES_HOST:-postgres}" PGUSER="$POSTGRES_USER" \
         PGPASSWORD="$POSTGRES_PASSWORD" PGDATABASE="$POSTGRES_DB" \
         OPERATION_LOCK=/data/agent/operation.lock MAINTENANCE_FILE=/data/agent/maintenance.json
  exec /opt/home-erp/scripts/restore-full.sh "$dir/$1" ${2:+"$2"}
' "$DEST" "$NAME" "${3:-}"
