#!/usr/bin/env bash
# Recuperação INDEPENDENTE da API e do serviço de backup, a partir do anfitrião.
# Lança um contentor descartável a partir da imagem do backup-agent, com os
# mesmos volumes e rede, e corre o restauro completo. Só precisa de Docker e do
# PostgreSQL da stack em execução. Depois da confirmação, PÁRA A API e só
# continua se confirmar que parou: nada pode ser escrito durante o restauro. A API
# fica parada; no fim, `docker compose -f compose.prod.yaml up -d --wait`.
#
#   cd deploy
#   ./scripts/recover.sh <destino> <home-erp-AAAAMMDDTHHMMSSZ> [opções]
#
# Opções (cada uma é um reconhecimento explícito de um risco; ver docs/operations/09):
#   --skip-safety-backup     não faz o backup de segurança do estado atual
#   --accept-legacy          aceita um backup anterior à 0.2.0 (sem metadados de compatibilidade)
#   --accept-newer-version   aceita um backup de versão mais recente com o MESMO esquema
#   --allow-older-schema     aceita um backup de esquema mais antigo (NÃO altera o esquema:
#                            depois, reiniciar a API para aplicar as migrations)
#   --allow-empty-target     aceita restaurar sobre uma base sem tabela de migrations
# Um backup inconsistente (metadados que não correspondem ao dump, migrations por
# concluir ou em falta) é SEMPRE recusado. Um de esquema mais recente ou divergente
# também, desde que a base de destino tenha as tabelas: sem elas não há com que comparar.
#
# <destino> é o identificador do destino autorizado (ex.: default), tal como
# em BACKUP_DESTINATIONS. É DESTRUTIVO: pede confirmação escrita.
set -euo pipefail
DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="${COMPOSE_PROJECT_NAME:-home-erp}"
DEST="${1:?Uso: recover.sh <destino> <nome-do-backup> [opções]}"
NAME="${2:?Uso: recover.sh <destino> <nome-do-backup> [opções]}"
shift 2
SKIP=""; ACK=""
for opt in "$@"; do
  case "$opt" in
    --skip-safety-backup) SKIP="--skip-safety-backup" ;;
    --accept-legacy) ACK="$ACK,legacy" ;;
    --accept-newer-version) ACK="$ACK,newer-version" ;;
    --allow-older-schema) ACK="$ACK,older-schema" ;;
    --allow-empty-target) ACK="$ACK,empty-target" ;;
    *) echo "Opção desconhecida: $opt" >&2; exit 1 ;;
  esac
done
ACK="${ACK#,}"
[[ "$DEST" =~ ^[a-z0-9][a-z0-9-]{0,31}$ ]] || { echo "Destino inválido." >&2; exit 1; }
[[ "$NAME" =~ ^home-erp(-prerestore)?-[0-9]{8}T[0-9]{6}Z$ ]] || { echo "Nome de backup inválido." >&2; exit 1; }

echo "Vai SUBSTITUIR a base de dados e os ficheiros do projeto «${PROJECT}» pelo backup $NAME."
# Alvo completo antes do pedido de confirmação (L09-05): a confirmação de um nome não basta.
echo "  destino autorizado:  $DEST"
echo "  projeto Compose:     $PROJECT"
echo "  base de dados:       ${POSTGRES_DB:-<POSTGRES_DB não definido neste ambiente>}"
echo "  servidor (host):     ${POSTGRES_HOST:-<POSTGRES_HOST não definido: o padrão do compose>}"
echo "  volumes substituídos: ${PROJECT}-pgdata e ${PROJECT}-files"
echo "O estado atual fica guardado (backup de segurança + cópias .pre-restore)."
read -r -p "Escreva RESTAURAR $NAME para continuar: " answer
[[ "$answer" == "RESTAURAR $NAME" ]] || { echo "Cancelado."; exit 1; }

cd "$DEPLOY_DIR"
# The write block only asks the API to stop writing; requests already being
# handled would go on. From the host, the proof asked for is that it is not running.
COMPOSE=(docker compose -p "$PROJECT" -f compose.prod.yaml)
refuse() { echo "FALHA: $1 Nada foi alterado nos dados. Se a API ficou parada: docker compose -f compose.prod.yaml up -d --wait (com as mesmas variáveis)." >&2; exit 1; }
echo "A parar a API: nada pode ser escrito durante o restauro."
"${COMPOSE[@]}" stop api || refuse "não foi possível parar a API."
running="$("${COMPOSE[@]}" ps -q --status running --status restarting --status paused api)" \
  || refuse "não foi possível confirmar que a API parou."
[[ -z "$running" ]] || refuse "a API continua a correr."
echo "A API fica parada. No fim, com as mesmas variáveis: docker compose -f compose.prod.yaml up -d --wait"
# O destino é resolvido DENTRO do contentor a partir da mesma lista autorizada.
exec "${COMPOSE[@]}" run --rm --no-deps -e "COMPAT_ACK=$ACK" --entrypoint bash backup-agent -c '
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
' "$DEST" "$NAME" "$SKIP"
