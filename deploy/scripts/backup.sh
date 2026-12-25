#!/usr/bin/env bash
# Backup consistente do Home ERP: ficheiros importados (tar) + base PostgreSQL
# (pg_dump -Fc) + contagens de referência + manifesto SHA-256.
#
#   BACKUP_DIR=/srv/backups/home-erp ./scripts/backup.sh [--prune] [--label prerestore]
#
# Não pára a aplicação. Os backups vão para um diretório FORA do repositório;
# copie-os também para outro disco/máquina.
#
# Um só instante: o dump, as contagens, as migrations e a lista dos originais
# saem do mesmo snapshot do PostgreSQL. Os ficheiros são arquivados DEPOIS desse
# instante, por isso cada linha de file_objects no dump já tem o ficheiro no
# disco; um ficheiro importado entretanto fica a mais no arquivo (inofensivo).
# No fim, cada original é conferido DENTRO do arquivo (SHA-256). Um original em
# falta ou alterado faz falhar o backup. Exceção: o backup de segurança
# (`prerestore`) guarda o que existe e fica marcado como incompleto, para não
# impedir o restauro que pode ser a forma de recuperar o ficheiro.
#
# O conjunto é construído em `.partial-<nome>`, verificado e só então renomeado;
# um backup interrompido nunca aparece como válido.
# --prune apaga apenas conjuntos antigos `home-erp-<data>`, mantendo os
# ${KEEP_LAST:-14} mais recentes e o último ensaiado com êxito (ver plan_retention
# em lib.sh). Conjuntos incompletos, com originais danificados, com data futura ou
# `prerestore` não contam nem são apagados.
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

# Sem omissão dentro da árvore do repositório: apagar o clone ou copiá-lo levaria os backups com ele.
[[ -n "${BACKUP_DIR:-}" ]] || die "defina BACKUP_DIR para um diretório fora do repositório"
[[ "$BACKUP_DIR" != "$DEPLOY_DIR"* ]] || die "BACKUP_DIR não pode estar dentro do repositório"
KEEP_LAST="${KEEP_LAST:-14}"
[[ "$KEEP_LAST" =~ ^[0-9]+$ && "$KEEP_LAST" -ge 1 ]] || die "KEEP_LAST inválido"
lock_operation
umask 077
# Com o bloqueio tomado, nenhum restauro está a meio: os restos que um restauro cortado deixou são órfãos (BKP-013).
if [[ "$MODE" == direct ]]; then remove_stale_restore_leftovers "${PGDATABASE:-}" "$FILES_DIR" ""; fi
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
# Working lists stay outside the set.
SCRATCH="$(mktemp -d)"
trap 'rm -rf -- "$TMP" "$SCRATCH" ${SNAPSHOT_DIR:+"$SNAPSHOT_DIR"}' EXIT
echo "[backup] destino: $DEST"

snapshot_open

echo "[backup] base de dados (pg_dump -Fc)"
db_dump "$SNAPSHOT_ID" > "$TMP/db.dump"

echo "[backup] contagens de referência"
snapshot_query "$COUNT_SQL" > "$TMP/counts.txt"

echo "[backup] esquema (migrations Prisma aplicadas)"
snapshot_query "$MIG_SQL" > "$TMP/migrations.txt"
[[ -s "$TMP/migrations.txt" ]] || die "não foi possível ler as migrations da base (_prisma_migrations vazia)"

snapshot_query "$FILES_SQL" > "$SCRATCH/originals.list"
snapshot_close || die "a sessão do snapshot falhou; o backup não é de um só instante"

echo "[backup] ficheiros importados"
files_pack "$TMP/files.tar.gz"

echo "[backup] originais: conferir cada um dentro do arquivo"
archive_sums "$TMP/files.tar.gz" > "$SCRATCH/archive.list" || die "não foi possível ler o arquivo de ficheiros"
BAD_ORIGINALS="$(check_archive_sums "$SCRATCH/archive.list" "$SCRATCH/originals.list")"
echo "[backup] $(grep -c . "$SCRATCH/originals.list" || true) originais referidos pela base"
ORIGINALS_NOTE=""
if [[ "$BAD_ORIGINALS" != 0 ]]; then
  [[ "$LABEL" == prerestore ]] || die "$BAD_ORIGINALS ficheiro(s) original(is) em falta ou alterado(s): este backup não seria restaurável. Os backups anteriores não foram alterados."
  echo "[backup] AVISO: $BAD_ORIGINALS ficheiro(s) original(is) em falta ou alterado(s). O backup de segurança guarda o que existe, mas está INCOMPLETO e não passa o ensaio de restauro."
  ORIGINALS_NOTE=" originals_damaged=$BAD_ORIGINALS"
fi

# meta=2: metadados de compatibilidade presentes (versão da aplicação e esquema).
# O INFO.txt vem ANTES do manifesto: ele traz originals_damaged, que decide se o conjunto
# é restaurável, por isso também tem de estar coberto pela soma (RV-04).
echo "created_utc=$STAMP project=$PROJECT app_version=${HOME_ERP_VERSION:-unknown} kind=${LABEL:-regular} meta=2 schema_count=$(wc -l < "$TMP/migrations.txt" | tr -d ' ') schema_latest=$(tail -1 "$TMP/migrations.txt")$ORIGINALS_NOTE" > "$TMP/INFO.txt"
(cd "$TMP" && for f in db.dump files.tar.gz counts.txt migrations.txt INFO.txt; do echo "$(sha256_of "$f")  $f"; done > SHA256SUMS)

"$DEPLOY_DIR/scripts/verify-backup.sh" "$TMP"

mv -- "$TMP" "$DEST"
trap - EXIT
rm -rf -- "$SCRATCH"
BYTES=0; for f in db.dump files.tar.gz counts.txt migrations.txt SHA256SUMS INFO.txt; do BYTES=$((BYTES + $(size_of "$DEST/$f"))); done

if [[ "$PRUNE" == 1 && -z "$LABEL" ]]; then
  echo "[backup] retenção: a manter os $KEEP_LAST mais recentes e o último ensaiado"
  plan_retention "$BACKUP_DIR" "$KEEP_LAST" "$STAMP" | while IFS= read -r old; do
    [[ -n "$old" && "$old" != "$NAME" ]] || continue
    echo "[backup] a apagar conjunto antigo: $old"
    rm -rf -- "${BACKUP_DIR:?}/$old"
  done
fi
echo "[backup] concluído: $NAME"
echo "RESULT name=$NAME bytes=$BYTES"
