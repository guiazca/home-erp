#!/usr/bin/env bash
# Backup consistente do Home ERP: base PostgreSQL (pg_dump -Fc) + ficheiros
# importados (tar) + manifesto SHA-256 + contagens para conferir no restauro.
#
#   BACKUP_DIR=/srv/backups/home-erp ./scripts/backup.sh [--prune]
#
# Não pára a aplicação (pg_dump é consistente). Os backups vão para um diretório
# FORA do repositório; copie-os também para outro disco/máquina.
# --prune apaga apenas conjuntos antigos com o nome home-erp-<data>, mantendo
# os ${KEEP_LAST:-14} mais recentes. Sem --prune nada é apagado.
source "$(dirname "$0")/lib.sh"

BACKUP_DIR="${BACKUP_DIR:-$DEPLOY_DIR/../backups}"
KEEP_LAST="${KEEP_LAST:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/home-erp-$STAMP"

umask 077
mkdir -p "$DEST"
echo "[backup] destino: $DEST"

echo "[backup] base de dados (pg_dump -Fc)"
"${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' > "$DEST/db.dump"

echo "[backup] ficheiros importados"
docker run --rm -v "${PROJECT}-files:/data:ro" -v "$DEST:/out" "$TOOLS_IMAGE" \
  tar czf /out/files.tar.gz -C /data .

echo "[backup] contagens de referência"
"${COMPOSE[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F" " -c "'"$COUNT_SQL"'"' > "$DEST/counts.txt"

(cd "$DEST" && for f in db.dump files.tar.gz counts.txt; do echo "$(sha256_of "$f")  $f"; done > SHA256SUMS)
echo "created_utc=$STAMP project=$PROJECT" > "$DEST/INFO.txt"

"$DEPLOY_DIR/scripts/verify-backup.sh" "$DEST"

if [[ "${1:-}" == "--prune" ]]; then
  echo "[backup] retenção: a manter os $KEEP_LAST mais recentes"
  # shellcheck disable=SC2012
  ls -1d "$BACKUP_DIR"/home-erp-????????T??????Z 2>/dev/null | sort | head -n "-$KEEP_LAST" | while read -r old; do
    echo "[backup] a apagar conjunto antigo: $old"
    rm -rf -- "$old"
  done
fi
echo "[backup] concluído: $DEST"
