#!/usr/bin/env bash
# Restauro REAL de um backup sobre a stack em execução. Só corre no contentor
# `backup-agent` (HOME_ERP_MODE=direct). DESTRUTIVO: substitui a base e os
# ficheiros atuais — por isso o chamador (serviço ou restore-full.sh) já
# verificou o backup, ensaiou o restauro isolado e fez um backup de segurança.
#
#   restore-live.sh <diretório do backup> [--maintenance]
#
# Estratégia sem janela de meia-restauração:
#   1. cria uma base NOVA (`<db>_restore_<data>`) e restaura lá; confere contagens;
#   2. extrai os ficheiros para uma pasta de preparação e confere os SHA-256;
#   3. só então troca: a base atual passa a `<db>_pre_restore_<data>` e a nova
#      ocupa o nome original; os ficheiros atuais vão para `.pre-restore-<data>`;
#   4. confere a stack restaurada; se falhar, DESFAZ a troca (rollback).
#
# Códigos de saída: 0 ok · 1 falhou ANTES de alterar o que quer que fosse ·
# 2 falhou depois da troca e o estado anterior foi reposto · 3 falhou e o
# estado é incerto (intervenção manual) · 75 outra operação em curso.
#
# --maintenance: este script cria/remove o ficheiro-bandeira que bloqueia as
# escritas na API (o serviço faz isso por si quando é ele a chamar).
source "$(dirname "$0")/lib.sh"
[[ "$MODE" == direct ]] || die "restore-live.sh só corre dentro do backup-agent (HOME_ERP_MODE=direct)."

DIR="$(cd "${1:?Uso: restore-live.sh <diretório do backup> [--maintenance]}" && pwd)"
OWN_MAINT=0; [[ "${2:-}" == "--maintenance" ]] && OWN_MAINT=1
MAINT_FILE="${MAINTENANCE_FILE:-}"
# A block that was already there (an earlier restore left the state uncertain) may
# only be removed by a restore that succeeds.
PREEXISTING="${HOME_ERP_MAINT_PREEXISTING:-}"
if [[ -z "$PREEXISTING" ]]; then PREEXISTING=0; [[ -n "$MAINT_FILE" && -f "$MAINT_FILE" ]] && PREEXISTING=1; fi

lock_operation
# The work folder briefly holds password hashes.
umask 077
DB="$PGDATABASE"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || die "nome de base inválido"

# Generate a unique timestamp: collision detection (BKP-021).
# If a restore with the same timestamp already exists, generate a new one with microsecond precision.
get_unique_stamp() {
  local base="$(date -u +%Y%m%dT%H%M%SZ)" attempt=0 testdb olddb testdir rc
  local stamp="$base"
  while [[ $attempt -lt 1000 ]]; do
    testdb="${DB}_restore_${stamp}"
    olddb="${DB}_pre_restore_${stamp}"
    testdir="$FILES_DIR/.restore-staging-$stamp"
    # Check if the timestamp would cause a collision (BKP-021):
    # - _restore_ database (new one being prepared)
    # - _pre_restore_ database (previous state backup)
    # - .restore-staging directory (staged files)
    # - .pre-restore directory (previous files)
    # Safe set -e handling: rc=0; command || rc=$?
    rc=0; db_state "$testdb" >/dev/null 2>&1 || rc=$?
    [[ "$rc" == 2 ]] && die "não foi possível consultar o PostgreSQL"
    local restore_ok=$([[ "$rc" == 1 ]] && echo 1 || echo 0)

    rc=0; db_state "$olddb" >/dev/null 2>&1 || rc=$?
    [[ "$rc" == 2 ]] && die "não foi possível consultar o PostgreSQL"
    local prerestore_ok=$([[ "$rc" == 1 ]] && echo 1 || echo 0)

    if [[ "$restore_ok" == 1 && "$prerestore_ok" == 1 && ! -e "$testdir" && ! -e "$FILES_DIR/.pre-restore-$stamp" ]]; then
      echo "$stamp"
      return 0
    fi
    # Append microseconds to generate unique timestamp
    attempt=$((attempt + 1))
    local micro=$((attempt % 1000000))
    stamp=$(date -u +%Y%m%dT%H%M%S)Z-${micro}
  done
  die "não foi possível gerar um identificador único para o restauro (limite de tentativas atingido)"
}

# Install temporary trap to show warning on early get_unique_stamp() failure (BKP-021 PostgreSQL errors)
trap '[[ -z "${HOME_ERP_SAFETY_WARNING:-}" ]] || echo "$HOME_ERP_SAFETY_WARNING" >&2' EXIT

STAMP="$(get_unique_stamp)"

# Remove temporary trap; it will be replaced with the full trap after resource initialization
trap - EXIT

NEWDB="${DB}_restore_${STAMP}"; OLDDB="${DB}_pre_restore_${STAMP}"
STAGE="$FILES_DIR/.restore-staging-$STAMP"; OLDF="$FILES_DIR/.pre-restore-$STAMP"
WORK="$(mktemp -d)"
SWAPPED=0; OLD_MOVING=0; STAGED_MOVING=0; DONE=0; HAD_DB=1; STAY_BLOCKED=0; LIVE_UNVERIFIED=0
set_maint() { [[ "$OWN_MAINT" == 1 && -n "$MAINT_FILE" ]] && echo "{\"since\":\"$(date -u +%FT%TZ)\",\"phase\":\"Restauro\",\"jobId\":\"cli\"}" > "$MAINT_FILE" || true; }
# Folga antes de remover a bandeira: a API observa-a de 500 em 500 ms e reinicia as ligações à base de dados.
clear_maint() { if [[ "$OWN_MAINT" == 1 && -n "$MAINT_FILE" ]]; then sleep "${MAINTENANCE_SETTLE_S:-3}"; rm -f "$MAINT_FILE"; fi; }

db_exists() {
  local rc=0
  db_state "$1" || rc=$?
  [[ "$rc" != 2 ]] || die "não foi possível consultar o PostgreSQL"
  return "$rc"
}

kill_sessions() { adm -c "ALTER DATABASE \"$1\" WITH ALLOW_CONNECTIONS false" -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$1' AND pid<>pg_backend_pid()" >/dev/null; }

# Desfaz o que a troca já fez, passo a passo e só com o que realmente existe.
# Falha (e o bloqueio fica) sempre que não consiga perguntar ao servidor.
rollback() {
  echo "[restore-live] ROLLBACK: a repor o estado anterior" >&2
  local ok=1 old=0 cur=0
  # Without a previous database there is no previous state to put back.
  [[ "$SWAPPED" == 1 && "$HAD_DB" == 0 ]] && return 1
  if [[ "$SWAPPED" == 1 ]]; then
    db_state "$OLDDB" || old=$?
    db_state "$DB" || cur=$?
    [[ "$old" != 2 && "$cur" != 2 ]] || return 1
    # Neither the previous copy nor a database under the name: nothing to put back.
    [[ "$old" == 0 || "$cur" == 0 ]] || return 1
    if [[ "$old" == 0 ]]; then
      { if [[ "$cur" == 0 ]]; then kill_sessions "$DB" && adm -c "ALTER DATABASE \"$DB\" RENAME TO \"${DB}_failed_${STAMP}\""; fi \
        && adm -c "ALTER DATABASE \"$OLDDB\" RENAME TO \"$DB\""; } || ok=0
    fi
  fi
  if [[ "$STAGED_MOVING" == 1 && -f "$WORK/staged.list" ]]; then
    while IFS= read -r name; do [[ -z "$name" ]] || rm -rf -- "${FILES_DIR:?}/$name" || ok=0; done < "$WORK/staged.list"
  fi
  if [[ "$OLD_MOVING" == 1 && -d "$OLDF" ]]; then
    find "$OLDF" -mindepth 1 -maxdepth 1 -exec mv -t "$FILES_DIR" {} + || ok=0
  fi
  if [[ "$SWAPPED" == 1 ]]; then
    adm -c "ALTER DATABASE \"$DB\" WITH ALLOW_CONNECTIONS true" || ok=0
  fi
  [[ "$ok" == 1 ]] && previous_state_is_back || return 1
  # Back under its own name with the mark it had: none, or still unfinished.
  local was="NULL"
  [[ "$LIVE_UNVERIFIED" == 0 ]] || was="'$PENDING_MARK'"
  [[ "$SWAPPED" == 0 ]] || adm -c "COMMENT ON DATABASE \"$DB\" IS $was" >/dev/null 2>&1 || true
  if [[ "$SWAPPED" == 1 ]]; then
    # A base que falhou a verificação não tem valor: a fonte de verdade é o backup.
    # As duas foram criadas por esta execução.
    adm -c "DROP DATABASE IF EXISTS \"${DB}_failed_${STAMP}\" WITH (FORCE)" || true
    adm -c "DROP DATABASE IF EXISTS \"$NEWDB\" WITH (FORCE)" || true
  fi
}

# Positive proof, asked of the server and of the disk: only this lets the block go.
previous_state_is_back() {
  if [[ "$SWAPPED" == 1 ]]; then
    local open old=0
    open="$(adm -c "select datallowconn from pg_database where datname='$DB'")" || return 1
    [[ "$open" == t ]] || return 1
    db_state "$OLDDB" || old=$?
    [[ "$old" == 1 ]] || return 1
    app_psql "$DB" -c 'select 1' >/dev/null || return 1
  fi
  [[ "$OLD_MOVING" == 0 ]] && return 0
  # The folder the files were moved into has to be there, and empty again.
  [[ -d "$OLDF" ]] || return 1
  local left
  left="$(ls -A "$OLDF")" || return 1
  [[ -z "$left" ]]
}

finish() {
  local rc=$?
  trap - EXIT
  # Clean up lock before any other cleanup (BKP-015)
  unlock_operation() {
    if [[ -n "${HOME_ERP_LOCK_FD:-}" ]]; then
      exec 9>&- 2>/dev/null || true
      unset HOME_ERP_LOCK_FD
    fi
  }
  unlock_operation
  # Whatever the outcome, the last word is that the way back is not a restorable backup.
  last_word() { [[ -z "${HOME_ERP_SAFETY_WARNING:-}" ]] || echo "$HOME_ERP_SAFETY_WARNING" >&2; }
  # O WORK só é apagado no fim: o rollback precisa da lista das entradas preparadas.
  if [[ "$DONE" == 1 ]]; then rm -rf -- "$WORK"; clear_maint; last_word; exit 0; fi
  # Stopped on a state that only the owner can sort out. 3, and never 1: on 1 the
  # backup-agent reports «nothing changed» and lifts the write block.
  if [[ "$STAY_BLOCKED" == 1 ]]; then
    adm -c "DROP DATABASE IF EXISTS \"$NEWDB\" WITH (FORCE)" >/dev/null 2>&1 || true
    rm -rf -- "$STAGE" "$WORK"
    last_word
    exit 3
  fi
  if [[ "$SWAPPED" == 0 && "$OLD_MOVING" == 0 ]]; then
    adm -c "DROP DATABASE IF EXISTS \"$NEWDB\" WITH (FORCE)" >/dev/null 2>&1 || true
    rm -rf -- "$STAGE" "$WORK"
    # «Nothing changed» also has to mean that the database is still there. If
    # someone else removed it during this run, the block stays.
    local now=0
    [[ "$HAD_DB" == 0 ]] || db_state "$DB" || now=$?
    # 1 = a base desapareceu; 2 = não foi possível confirmar (erro de consulta). Nos dois casos fica bloqueada (L10-03).
    if [[ "$now" == 1 ]]; then
      echo "[restore-live] a base de destino desapareceu durante o restauro: as escritas ficam bloqueadas." >&2
      last_word
      exit 3
    fi
    if [[ "$now" == 2 ]]; then
      echo "[restore-live] não foi possível confirmar a base de destino: as escritas ficam bloqueadas." >&2
      last_word
      exit 3
    fi
    [[ "$PREEXISTING" == 1 ]] || clear_maint
    echo "[restore-live] falhou antes de alterar o estado; nada foi alterado." >&2
    last_word
    exit 1
  fi
  if rollback; then
    rm -rf -- "$STAGE" "$OLDF" "$WORK"
    [[ "$PREEXISTING" == 1 ]] || clear_maint
    echo "[restore-live] falhou; estado anterior reposto." >&2
    last_word
    exit 2
  fi
  rm -rf -- "$WORK"
  echo "[restore-live] falhou (código $rc) e o rollback também falhou: INTERVENÇÃO MANUAL (ver docs/operations/09-backup-e-restauracao.md)." >&2
  last_word
  exit 3
}
trap finish EXIT

set_maint
check_interrupted_state "$DB" "$STAMP" || { STAY_BLOCKED=1; exit 3; }
# Restos de restauros anteriores que foram cortados (BKP-013): só depois de saber que o estado é normal.
remove_stale_restore_leftovers "$DB" "$FILES_DIR" "$STAMP"
db_exists "$DB" || HAD_DB=0
"$DEPLOY_DIR/scripts/verify-backup.sh" "$DIR"

echo "[restore-live] 1/5 restaurar para a base nova $NEWDB"
adm -c "CREATE DATABASE \"$NEWDB\""
pg_restore -d "$NEWDB" --no-owner --exit-on-error < "$DIR/db.dump"
app_psql "$NEWDB" -c "$COUNT_SQL" > "$WORK/counts.new"
diff -u "$DIR/counts.txt" "$WORK/counts.new" || die "contagens da base restaurada diferentes das do backup"

app_psql "$NEWDB" -c "$MIG_SQL" > "$WORK/backup.mig"
# Contado antes de chamar a verificação: numa substituição dentro dos argumentos, uma falha da consulta
# deixaria o valor vazio e a verificação passaria (fail-open).
unfinished="$(app_psql "$NEWDB" -c "$UNFIN_SQL")" || die "não foi possível contar as migrations por concluir do backup"
run_compat "$DIR" "$WORK/backup.mig" "$unfinished" "$WORK" || die "backup incompatível ou não comprovadamente seguro para este sistema (ver [compat])"

# A backup brings back what was ended since it was made: sessions that were logged
# out, recovery links and invitations already used or cancelled. All of them end;
# people sign in again. Row counts do not change.
app_psql "$NEWDB" -c "
DO \$\$
BEGIN
  IF to_regclass('core.sessions') IS NOT NULL THEN
    UPDATE core.sessions SET \"revokedAt\" = now() WHERE \"revokedAt\" IS NULL;
  END IF;
  IF to_regclass('core.password_reset_tokens') IS NOT NULL THEN
    UPDATE core.password_reset_tokens SET \"revokedAt\" = now() WHERE \"revokedAt\" IS NULL AND \"usedAt\" IS NULL;
  END IF;
  IF to_regclass('core.household_invites') IS NOT NULL THEN
    UPDATE core.household_invites SET \"revokedAt\" = now() WHERE \"revokedAt\" IS NULL AND \"acceptedAt\" IS NULL;
  END IF;
END
\$\$;" >/dev/null

# Access: reconciled with the state being replaced (decision D12).
echo "[restore-live] reconciliar acessos com o estado atual"
export_current() { # <ficheiro> <consulta> [<banco>]
  local db="${3:-$DB}"
  psql -X -q -v ON_ERROR_STOP=1 -d "$db" -c "COPY ($2) TO STDOUT WITH (FORMAT csv)" > "$WORK/$1" 2>/dev/null
}
has_column() { # <tabela> <coluna> [<banco>]
  local db="${3:-$DB}"
  [[ "$(psql -X -q -At -d "$db" -c "select count(*) from information_schema.columns where table_schema in ('core','finance') and table_name='$1' and column_name='$2'" 2>/dev/null)" == "1" ]]
}
# Try to export access from the current database. If the current database is
# inaccessible (closed or inconsistent), try to find a pre_restore copy that
# may hold the actual current state from an interrupted restore (BKP-011).
recover_access_state() {
  local source_db="$DB" recovered=0
  if ! export_current cur_users.csv 'select id, "passwordHash", "hashVersion", "isActive" from core.users'; then
    # Find the most recent pre_restore database, which may be the actual current
    # state left from an interrupted restore that the user is now recovering from.
    local pre_restore
    pre_restore="$(adm -c "select datname from pg_database where $(pre_restore_where "$DB") order by $(copy_order) limit 1" 2>/dev/null)"
    if [[ -n "$pre_restore" ]]; then
      source_db="$pre_restore"
      recovered=1
      echo "[restore-live] a base atual está inacessível; usando cópia de um restauro anterior para recuperar os acessos" >&2
    fi
  fi
  REVOKED='"revokedAt", "revokedById"'
  has_column household_memberships revokedAt "$source_db" || REVOKED='null::timestamptz, null::uuid'
  if export_current cur_users.csv 'select id, "passwordHash", "hashVersion", "isActive" from core.users' "$source_db" \
    && export_current cur_members.csv "select id, \"householdId\", \"userId\", role, $REVOKED from core.household_memberships" "$source_db" \
    && export_current cur_admin.csv 'select "adminUserId" from core.instance_settings where id = 1 and "adminUserId" is not null' "$source_db"; then
    [[ "$recovered" == 0 ]] || echo "[restore-live] acessos recuperados com êxito da cópia anterior" >&2
  else
    # Never a partial picture: without all of it, everyone but the administrator is blocked.
    : > "$WORK/cur_users.csv"; : > "$WORK/cur_members.csv"; : > "$WORK/cur_admin.csv"
    echo "[restore-live] AVISO: não foi possível ler os acessos atuais. Só o administrador pode entrar; reveja os restantes acessos." >&2
  fi
}
recover_access_state
(cd "$WORK" && psql -X -q -v ON_ERROR_STOP=1 --single-transaction -d "$NEWDB" -f "$DEPLOY_DIR/scripts/reconcile-access.sql") \
  || die "não foi possível reconciliar os acessos; o restauro não avança"
rm -f "$WORK"/cur_*.csv

echo "[restore-live] 2/5 preparar e conferir os ficheiros"
mkdir -p "$STAGE"
check_archive_members "$DIR/files.tar.gz" || die "arquivo de ficheiros com membros não aceites (links, caminhos absolutos ou ..)"
tar xzf "$DIR/files.tar.gz" -C "$STAGE"
# A set made by an earlier version may carry it: moved in, it would replace the
# mark of this installation, and a rollback would then delete it.
rm -f -- "$STAGE/$INSTALLATION_MARKER"
app_psql "$NEWDB" -c "$FILES_SQL" > "$WORK/files.list"
BAD="$(check_files_sha "$STAGE" "$WORK/files.list")"
[[ "$BAD" == "0" ]] || die "$BAD ficheiro(s) preparados com SHA-256 diferente ou em falta"

# The restored database takes the name already marked as not verified.
adm -c "COMMENT ON DATABASE \"$NEWDB\" IS '$PENDING_MARK'"

if db_exists "$DB"; then
  live_mark="$(adm -c "select $MARK_SQL from pg_database where datname='$DB'")"
  if [[ "$live_mark" == "$PENDING_MARK" ]]; then LIVE_UNVERIFIED=1; fi
  echo "[restore-live] 3/5 trocar a base (a atual fica em $OLDDB)"
  # From here on the database may be closed or renamed: a failure has to roll back.
  SWAPPED=1
  kill_sessions "$DB"
  # The mark goes through the rename with it: from here on the copy says it belongs
  # to an unfinished restore. This also removes any older mark, such as the one a
  # copy put back by hand still has.
  adm -c "COMMENT ON DATABASE \"$DB\" IS '$PENDING_MARK'"
  adm -c "ALTER DATABASE \"$DB\" RENAME TO \"$OLDDB\""
  adm -c "ALTER DATABASE \"$NEWDB\" RENAME TO \"$DB\""
  adm -c "ALTER DATABASE \"$DB\" WITH ALLOW_CONNECTIONS true"
  adm -c "ALTER DATABASE \"$OLDDB\" WITH ALLOW_CONNECTIONS true"
else
  # Nothing to keep or to roll back to: a failure from here on stays blocked.
  # It was there when this run started: someone else removed it meanwhile.
  if [[ "$HAD_DB" == 1 ]]; then STAY_BLOCKED=1; die "a base de destino desapareceu durante o restauro"; fi
  echo "[restore-live] 3/5 a base de destino não existe: a restaurada toma o seu nome"
  SWAPPED=1
  adm -c "ALTER DATABASE \"$NEWDB\" RENAME TO \"$DB\""
fi

echo "[restore-live] 4/5 trocar os ficheiros (os atuais ficam em .pre-restore-$STAMP)"
mkdir -p "$OLDF"
ls -A "$STAGE" > "$WORK/staged.list"
OLD_MOVING=1
find "$FILES_DIR" -mindepth 1 -maxdepth 1 ! -name '.*' -exec mv -t "$OLDF" {} +
STAGED_MOVING=1
find "$STAGE" -mindepth 1 -maxdepth 1 -exec mv -t "$FILES_DIR" {} +
rmdir "$STAGE"

# Gancho de teste (nunca definido em produção): prova o rollback depois da troca.
[[ -z "${RESTORE_TEST_FAIL_AFTER_SWAP:-}" ]] || die "falha simulada após a troca (teste do rollback)"

echo "[restore-live] 5/5 verificação final da stack restaurada"
app_psql "$DB" -c "$COUNT_SQL" > "$WORK/counts.live"
diff -u "$DIR/counts.txt" "$WORK/counts.live" || die "contagens finais diferentes"
app_psql "$DB" -c "$FILES_SQL" > "$WORK/files.live"
BAD="$(check_files_sha "$FILES_DIR" "$WORK/files.live")"
[[ "$BAD" == "0" ]] || die "$BAD ficheiro(s) finais com SHA-256 diferente ou em falta"

# Verified: from here on nothing may undo this restore.
DONE=1
# The installation is recorded outside the database (instance/installation.ts in
# the API). On a new server nothing else in these volumes may say it had data.
record_installation() {
  local users
  users="$(user_count "$DB")" || return 1
  [[ "$users" == 0 || -e "$FILES_DIR/$INSTALLATION_MARKER" ]] || : > "$FILES_DIR/$INSTALLATION_MARKER"
}
record_installation \
  || echo "[restore-live] aviso: não foi possível registar a instalação no volume de ficheiros; reinicie a API para a registar" >&2
# If this cannot be cleared, the next restore keeps everything.
adm -c "COMMENT ON DATABASE \"$DB\" IS NULL" >/dev/null \
  || echo "[restore-live] aviso: a base em uso ficou marcada como não verificada; o próximo restauro não apaga cópias" >&2

# Nothing is ever removed here: no earlier copy, no earlier folder of files. A
# verified restore proves the new state, not that what an older copy or folder
# holds exists anywhere else, and a folder may hold files of a copy with another
# date. Removing them is a decision for the owner (docs/operations/09).
#
# What stays to do is to say what the copy set aside by this restore is. A copy
# marked as replaced by a completed restore is not offered as the one to put back
# over a missing database. A failure here leaves it as unfinished, which only
# makes the next restore more careful.
mark_replaced() {
  local pending
  [[ "$HAD_DB" == 1 ]] || return 0
  # While an earlier restore stays unfinished, what this one replaced may hold what
  # the copy of that one needs: it is left without a mark, and so never counts as
  # replaced.
  pending="$(newest_copy "$DB" "datname <> '$OLDDB' and $MARK_SQL = '$PENDING_MARK'")" || return 1
  if [[ -n "$pending" ]]; then
    adm -c "COMMENT ON DATABASE \"$OLDDB\" IS NULL" >/dev/null || true
    echo "[restore-live] AVISO: «${pending}», de um restauro que não terminou, continua por resolver." >&2
    return 0
  fi
  # What was just replaced had itself never been verified: its copy stays marked
  # as unfinished.
  if [[ "$LIVE_UNVERIFIED" == 1 ]]; then
    echo "[restore-live] AVISO: a base substituída vinha de um restauro que não terminou. «${OLDDB}» fica marcada como tal." >&2
    return 0
  fi
  adm -c "COMMENT ON DATABASE \"$OLDDB\" IS '$REPLACED_MARK'" >/dev/null \
    || echo "[restore-live] aviso: não foi possível marcar $OLDDB como substituída" >&2
}
# In a «||» list on purpose: no failure in there may reach the rollback.
mark_replaced || echo "[restore-live] aviso: não foi possível atualizar a marca da cópia anterior" >&2

clear_maint
echo "[restore-live] RESTAURO CONCLUÍDO E VERIFICADO (base anterior em $OLDDB; os ficheiros que estavam no volume em .pre-restore-$STAMP). Nenhuma cópia é apagada automaticamente: ocupam espaço até serem apagadas à mão."
