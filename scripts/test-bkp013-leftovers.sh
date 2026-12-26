#!/usr/bin/env bash
# BKP-013 (#145): the real backup flow, deploy/scripts/backup.sh in direct mode,
# removes the leftovers of an interrupted restore and keeps what must stay.
#
# Throwaway everything: a PostgreSQL 17 container with the project's migrations
# applied, a temporary file directory and backup directory, all synthetic. Nothing
# here touches a database or a volume that already exists on this machine.
#
#   Needs Docker, and the workspace installed (`pnpm install`) to apply the migrations.
#   bash scripts/test-bkp013-leftovers.sh
#
# Expected: the orphaned restore database and staging folder are gone; the
# `_pre_restore_` database, the database still in use, and the normal file stay;
# the backup succeeds. Not part of CI: it needs a Docker daemon the job does not have.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN="home-erp-bkp013-$$"
NET="$RUN-net"; PG="$RUN-pg"; TOOLS="$RUN-tools"
PW="$(openssl rand -hex 12)"
PORT="${BKP013_PORT:-55537}"
WORK="$(mktemp -d)"
ORPHAN_DB="homeerp_restore_20261101T000000Z"
ORPHAN_STAGING=".restore-staging-20261101T000000Z"
PROTECTED_DB="homeerp_pre_restore_20261101T000000Z"
IN_USE_DB="homeerp_restore_20261102T000000Z"

cleanup() {
  docker rm -f "$PG" "$TOOLS" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
  rm -rf -- "$WORK"
}
trap cleanup EXIT

fail() { echo "✗ $*" >&2; exit 1; }
psql_pg() { docker exec -e PGPASSWORD="$PW" "$PG" psql -X -q -At -U postgres -d postgres -v ON_ERROR_STOP=1 -c "$1"; }
databases() { psql_pg "select datname from pg_database where datname like 'homeerp%' order by datname"; }

docker network create "$NET" >/dev/null
docker run -d --name "$PG" --network "$NET" -p "127.0.0.1:$PORT:5432" \
  -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=homeerp postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do
  docker exec "$PG" pg_isready -h 127.0.0.1 -U postgres -d homeerp -q 2>/dev/null && break
  sleep 1
done

# The project's own migrations, so the backup's schema checks see a real schema.
( cd "$ROOT/apps/api" && DATABASE_URL="postgresql://postgres:$PW@127.0.0.1:$PORT/homeerp?schema=public" pnpm exec prisma migrate deploy >/dev/null )

# Leftovers of an interrupted restore, with valid names, and a protected copy.
psql_pg "create database \"$ORPHAN_DB\""
psql_pg "create database \"$PROTECTED_DB\""
psql_pg "create database \"$IN_USE_DB\""
# A session open on the database of the restore that is still running: it must stay.
docker exec -d -e PGPASSWORD="$PW" "$PG" psql -X -q -U postgres -d "$IN_USE_DB" -c "select pg_sleep(300)"
sleep 1

mkdir -p "$WORK/files/$ORPHAN_STAGING" "$WORK/backups"
echo "synthetic original" > "$WORK/files/$ORPHAN_STAGING/copy.txt"
echo "synthetic file" > "$WORK/files/normal.txt"
NORMAL_SUM_BEFORE="$(shasum -a 256 "$WORK/files/normal.txt" | cut -d' ' -f1)"

echo "== antes"
databases | sed 's/^/   base: /'
ls -A "$WORK/files" | sed 's/^/   ficheiro: /'

docker run --rm --name "$TOOLS" --network "$NET" \
  -v "$ROOT/deploy:/app/deploy:ro" \
  -v "$WORK/files:/data/files" \
  -v "$WORK/backups:/data/backups" \
  -e HOME_ERP_MODE=direct -e PGHOST="$PG" -e PGPORT=5432 -e PGUSER=postgres -e PGPASSWORD="$PW" \
  -e PGDATABASE=homeerp -e FILES_DIR=/data/files -e BACKUP_DIR=/data/backups \
  postgres:17-bookworm bash /app/deploy/scripts/backup.sh >"$WORK/backup.log" 2>&1 \
  || { cat "$WORK/backup.log" >&2; fail "o backup falhou"; }

echo "== depois"
databases | sed 's/^/   base: /'
ls -A "$WORK/files" | sed 's/^/   ficheiro: /'

# Each expectation fails the script on its own, with the reason.
# Uma consulta que falha não pode contar como «apagada» (L13-09): a lista é lida primeiro.
DBS_AFTER="$(databases)" || fail "não foi possível listar as bases depois do restauro"
if grep -qx "$ORPHAN_DB" <<< "$DBS_AFTER"; then fail "a base órfã $ORPHAN_DB não foi apagada"; fi
echo "✓ base órfã apagada"
[[ ! -e "$WORK/files/$ORPHAN_STAGING" ]] || fail "a pasta órfã $ORPHAN_STAGING não foi apagada"
echo "✓ pasta órfã apagada"
databases | grep -qx "$PROTECTED_DB" || fail "a base protegida $PROTECTED_DB foi apagada"
echo "✓ base _pre_restore_ preservada"
databases | grep -qx "$IN_USE_DB" || fail "a base em uso $IN_USE_DB foi apagada"
echo "✓ base com ligação aberta preservada"
[[ "$(shasum -a 256 "$WORK/files/normal.txt" | cut -d' ' -f1)" == "$NORMAL_SUM_BEFORE" ]] || fail "o ficheiro normal mudou"
echo "✓ ficheiro normal intacto"
grep -q "apagada a base de um restauro que não terminou: «${ORPHAN_DB}»" "$WORK/backup.log" || fail "o registo não diz que apagou a base"
grep -q "apagada a pasta de preparação de um restauro que não terminou: «${ORPHAN_STAGING}»" "$WORK/backup.log" || fail "o registo não diz que apagou a pasta"
echo "✓ o registo do backup diz o que apagou"
set_count="$(find "$WORK/backups" -mindepth 1 -maxdepth 1 -type d -name 'home-erp-*' ! -name '.partial-*' | wc -l | tr -d ' ')"
[[ "$set_count" == 1 ]] || fail "esperava um conjunto de backup, há $set_count"
echo "✓ backup concluído com sucesso"
echo "BKP-013 real-flow rehearsal: all checks passed"
