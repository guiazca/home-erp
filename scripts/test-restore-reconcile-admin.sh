#!/usr/bin/env bash
# Regressão (BKP-009, decisão D12): a reconciliação de acessos de um restauro não
# pode falhar quando o administrador atual não existe na base restaurada.
#
# Corre `deploy/scripts/reconcile-access.sql` contra um PostgreSQL descartável,
# sem rede e sem portas, com um esquema mínimo INVENTADO (só as tabelas que o
# SQL toca) e UUIDs fixos fictícios. Não usa dados reais nem a stack de desenvolvimento.
#
#   scripts/test-restore-reconcile-admin.sh
#
# Requer Docker e a imagem postgres:17-bookworm (já descarregada).
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SQL="$REPO/deploy/scripts/reconcile-access.sql"
IMAGE="postgres:17-bookworm"
NAME="home-erp-reconcile-test-$$"
WORK="$(mktemp -d)"
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

# Identificadores fictícios e fixos.
BACKUP_ADMIN="00000000-0000-4000-8000-0000000000b1"   # existe na base restaurada
CURRENT_ADMIN="00000000-0000-4000-8000-0000000000c1"  # criado DEPOIS do backup: não existe na base restaurada
MEMBER="00000000-0000-4000-8000-0000000000d1"
HOUSEHOLD="00000000-0000-4000-8000-0000000000e1"

fail=0
check() { # check <descrição> <valor obtido> <valor esperado>
  if [[ "$2" == "$3" ]]; then echo "OK    $1"; else echo "FALHA $1 (obtido: '$2', esperado: '$3')"; fail=1; fi
}

start_db() {
  docker run -d --name "$NAME" --network none --tmpfs /var/lib/postgresql/data \
    -e POSTGRES_USER=reconcile -e POSTGRES_PASSWORD=descartavel -e POSTGRES_DB=restored \
    -v "$REPO/deploy/scripts:/scripts:ro" -v "$WORK:/work" "$IMAGE" >/dev/null
  for _ in $(seq 1 60); do
    docker exec "$NAME" pg_isready -U reconcile -d restored >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "FALHA: PostgreSQL de teste não arrancou" >&2; exit 1
}

psql_in() { docker exec -w /work "$NAME" psql -X -q -At -v ON_ERROR_STOP=1 -U reconcile -d restored "$@"; }

# Base restaurada (fictícia): só o administrador do backup e a sua conta.
schema() {
  psql_in -c "
    create schema core; create table core.users (id uuid primary key, \"passwordHash\" text, \"hashVersion\" int, \"isActive\" boolean, \"createdAt\" timestamptz default now());
    create table core.instance_settings (id int primary key, \"adminUserId\" uuid references core.users(id), \"registrationOpen\" boolean);
    create table core.household_memberships (id uuid primary key, \"householdId\" uuid, \"userId\" uuid, role text);
    create table core.audit_events (id uuid primary key, \"householdId\" uuid, \"actorType\" text, action text, \"entityType\" text, \"entityId\" text, reason text);
    insert into core.users (id, \"passwordHash\", \"hashVersion\", \"isActive\") values ('$BACKUP_ADMIN', 'hash-do-backup', 1, true);
    insert into core.instance_settings (id, \"adminUserId\", \"registrationOpen\") values (1, '$BACKUP_ADMIN', true);
    insert into core.household_memberships (id, \"householdId\", \"userId\", role) values (gen_random_uuid(), '$HOUSEHOLD', '$BACKUP_ADMIN', 'OWNER');"
}

# Estado ATUAL (o que vai ser substituído): administrador criado depois do backup.
current_state() { # current_state <admin uuid ou vazio>
  printf '%s,%s,%s,%s\n' "$CURRENT_ADMIN" 'hash-atual' 1 t > "$WORK/cur_users.csv"
  printf '%s,%s,%s,%s,%s,%s\n' "$(uuidgen | tr A-Z a-z)" "$HOUSEHOLD" "$CURRENT_ADMIN" OWNER '' '' > "$WORK/cur_members.csv"
  if [[ -n "$1" ]]; then echo "$1" > "$WORK/cur_admin.csv"; else : > "$WORK/cur_admin.csv"; fi
}

run_reconcile() {
  # Igual ao restore-live.sh: um só comando psql, com ON_ERROR_STOP, a partir do diretório de trabalho.
  docker exec -w /work "$NAME" psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U reconcile -d restored -f /scripts/reconcile-access.sql
}

admin_now() { psql_in -c "select \"adminUserId\" from core.instance_settings where id = 1"; }
reg_open() { psql_in -c "select \"registrationOpen\" from core.instance_settings where id = 1"; }

echo "== Cenário A: o administrador atual não existe no backup (caso que falhava)"
start_db; schema; current_state "$CURRENT_ADMIN"
if run_reconcile >"$WORK/a.log" 2>&1; then
  check "reconciliação concluída" "sim" "sim"
  check "administrador = o do backup (existe na base restaurada)" "$(admin_now)" "$BACKUP_ADMIN"
  check "registo público fechado" "$(reg_open)" "f"
else
  check "reconciliação concluída" "não" "sim"; sed 's/^/    /' "$WORK/a.log" | tail -5
fi
docker rm -f "$NAME" >/dev/null

echo "== Cenário B: o administrador atual existe no backup"
start_db; schema; current_state "$BACKUP_ADMIN"
if run_reconcile >"$WORK/b.log" 2>&1; then
  check "administrador mantém-se o atual" "$(admin_now)" "$BACKUP_ADMIN"
else
  check "reconciliação concluída" "não" "sim"; tail -3 "$WORK/b.log"
fi
docker rm -f "$NAME" >/dev/null

echo "== Cenário C: estado atual sem administrador conhecido"
start_db; schema; current_state ""
if run_reconcile >"$WORK/c.log" 2>&1; then
  check "administrador = o do backup" "$(admin_now)" "$BACKUP_ADMIN"
else
  check "reconciliação concluída" "não" "sim"; tail -3 "$WORK/c.log"
fi
docker rm -f "$NAME" >/dev/null

if [[ $fail -ne 0 ]]; then echo "RESULTADO: FALHOU"; exit 1; fi
echo "RESULTADO: OK (3 cenários)"
