#!/usr/bin/env bash
# Backup consistente do Home ERP: ficheiros importados (tar) + base PostgreSQL
# (pg_dump -Fc) + contagens de referência + manifesto SHA-256.
#
#   BACKUP_DIR=/srv/backups/home-erp ./scripts/backup.sh [--prune] [--label prerestore]
#
# Não pára a aplicação (pg_dump é consistente). Os backups vão para um diretório
# FORA do repositório; copie-os também para outro disco/máquina.
#
# Correspondência entre base e ficheiros: os ficheiros são copiados ANTES da
# base. Um ficheiro importado entre os dois passos fica no arquivo sem linha na
# base (inofensivo); nunca o contrário (linha na base sem ficheiro).
#
# O conjunto é construído em `.partial-<nome>`, verificado e só então renomeado;
# um backup interrompido nunca aparece como válido.
# --prune apaga apenas conjuntos antigos `home-erp-<data>`, mantendo os
# ${KEEP_LAST:-14} mais recentes (os `prerestore` nunca são apagados aqui).
source "$(dirname "$0")/lib.sh"

PRUNE=0; LABEL=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --prune) PRUNE=1 ;;
    --label) shift; LABEL="${1:-}"; [[ "$LABEL" == "prerestore" ]] || die "etiqueta inválida (só «prerestore»)" ;;
    *) die "argumento desconhecido: $1" ;;
  esac
  shift
done

BACKUP_DIR="${BACKUP_DIR:-$DEPLOY_DIR/../backups}"
KEEP_LAST="${KEEP_LAST:-14}"
[[ "$KEEP_LAST" =~ ^[0-9]+$ && "$KEEP_LAST" -ge 1 ]] || die "KEEP_LAST inválido"
lock_operation
umask 077
mkdir -p "$BACKUP_DIR"
# Dois backups no mesmo segundo teriam o mesmo nome: espera pelo segundo seguinte.
for _ in 1 2 3 4 5; do
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
  NAME="home-erp-${LABEL:+$LABEL-}$STAMP"
  DEST="$BACKUP_DIR/$NAME"
  TMP="$BACKUP_DIR/.partial-$NAME"
  [[ ! -e "$DEST" && ! -e "$TMP" ]] && break
  sleep 1
done
[[ ! -e "$DEST" && ! -e "$TMP" ]] || die "$NAME já existe"
mkdir "$TMP"
trap 'rm -rf -- "$TMP"' EXIT
echo "[backup] destino: $DEST"

echo "[backup] ficheiros importados"
files_pack "$TMP/files.tar.gz"

echo "[backup] base de dados (pg_dump -Fc) + contagens no MESMO snapshot [CONTRAFACTUAL]"
coproc SNAP { psql -X -q -At -F' ' -v ON_ERROR_STOP=1; }
SNAP_IN=${SNAP[1]}; SNAP_PID_=$SNAP_PID
echo "BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT pg_export_snapshot();" >&"$SNAP_IN"
read -r SID <&"${SNAP[0]}"
pg_dump -Fc --no-owner --snapshot="$SID" > "$TMP/db.dump"
printf '\\o %s\n%s;\n\\o\nCOMMIT;\n\\q\n' "$TMP/counts.txt" "$(echo "$COUNT_SQL" | tr '\n' ' ')" >&"$SNAP_IN"
wait "$SNAP_PID_"

echo "[backup] esquema (migrations Prisma aplicadas)"
db_migrations > "$TMP/migrations.txt"
[[ -s "$TMP/migrations.txt" ]] || die "não foi possível ler as migrations da base (_prisma_migrations vazia)"

(cd "$TMP" && for f in db.dump files.tar.gz counts.txt migrations.txt; do echo "$(sha256_of "$f")  $f"; done > SHA256SUMS)
# meta=2: metadados de compatibilidade presentes (versão da aplicação e esquema).
echo "created_utc=$STAMP project=$PROJECT app_version=${HOME_ERP_VERSION:-unknown} kind=${LABEL:-regular} meta=2 schema_count=$(wc -l < "$TMP/migrations.txt" | tr -d ' ') schema_latest=$(tail -1 "$TMP/migrations.txt")" > "$TMP/INFO.txt"

"$DEPLOY_DIR/scripts/verify-backup.sh" "$TMP"

mv -- "$TMP" "$DEST"
trap - EXIT
BYTES=0; for f in db.dump files.tar.gz counts.txt migrations.txt SHA256SUMS INFO.txt; do BYTES=$((BYTES + $(size_of "$DEST/$f"))); done

if [[ "$PRUNE" == 1 && -z "$LABEL" ]]; then
  echo "[backup] retenção: a manter os $KEEP_LAST mais recentes"
  # shellcheck disable=SC2012
  ls -1d "$BACKUP_DIR"/home-erp-????????T??????Z 2>/dev/null | sort | head -n "-$KEEP_LAST" | while read -r old; do
    echo "[backup] a apagar conjunto antigo: $(basename "$old")"
    rm -rf -- "$old"
  done
fi
echo "[backup] concluído: $NAME"
echo "RESULT name=$NAME bytes=$BYTES"
