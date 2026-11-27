#!/usr/bin/env bash
# Runs INSIDE one throwaway backup-agent container (--network none): the image's real
# backup.sh / restore-full.sh / compat-cli.js against a local PostgreSQL with the audited
# migrations (/mig) and no user data. Prints one VERDICT line per case.
set -uo pipefail
S=/opt/home-erp/scripts; BIN=/usr/lib/postgresql/17/bin
mkdir -p /tmp/sock /tmp/files /tmp/backups
$BIN/initdb -D /tmp/livepg -U postgres --auth=trust >/dev/null
$BIN/pg_ctl -D /tmp/livepg -w -l /tmp/livepg.log -o "-c listen_addresses= -c unix_socket_directories=/tmp/sock -c fsync=off -c shared_buffers=32MB" start >/dev/null
trap '$BIN/pg_ctl -D /tmp/livepg -m immediate stop >/dev/null 2>&1' EXIT
export PGHOST=/tmp/sock PGUSER=postgres PGDATABASE=homeerp PGPASSWORD=unused
export HOME_ERP_MODE=direct FILES_DIR=/tmp/files OPERATION_LOCK=/tmp/op.lock MAINTENANCE_SETTLE_S=0
q() { psql -X -q -At -v ON_ERROR_STOP=1 -d "${2:-homeerp}" -c "$1"; }
createdb tpl
for d in $(ls -d /mig/2*/ | sort); do psql -X -q -v ON_ERROR_STOP=1 -d tpl -f "$d/migration.sql" >/dev/null || { echo "migration failed $d"; exit 2; }; done
q 'create table _prisma_migrations (id varchar(36) primary key, checksum varchar(64) not null, finished_at timestamptz, migration_name varchar(255) not null, logs text, rolled_back_at timestamptz, started_at timestamptz not null default now(), applied_steps_count int not null default 0)' tpl
n=0; for d in $(ls -d /mig/2*/ | sort); do n=$((n+1)); q "insert into _prisma_migrations(id,checksum,finished_at,migration_name,applied_steps_count) values ('m$n','$(sha256sum "$d/migration.sql" | cut -d' ' -f1)',now(),'$(basename "$d")',1)" tpl; done
echo "migrations applied: $n"
fake() { q "insert into _prisma_migrations(id,checksum,finished_at,migration_name,applied_steps_count) values ('$1','x',${3:-now()},'$2',1)"; }
unfake() { q "delete from _prisma_migrations where id='$1'"; }
reset_live() {
  for db in $(q "select datname from pg_database where datname like 'homeerp%'" postgres); do q "drop database \"$db\" with (force)" postgres; done
  createdb -T tpl homeerp; rm -rf /tmp/files/* /tmp/files/.pre-restore-* /tmp/maint.json /tmp/backups/*
}
mkbackup() { # <version|UNSET>  -> sets DIR
  if [[ "$1" == UNSET ]]; then env -u HOME_ERP_VERSION BACKUP_DIR=/tmp/backups $S/backup.sh >/tmp/backup.log 2>&1
  else HOME_ERP_VERSION="$1" BACKUP_DIR=/tmp/backups $S/backup.sh >/tmp/backup.log 2>&1; fi || { cat /tmp/backup.log; exit 2; }
  DIR="$(ls -d /tmp/backups/home-erp-2* | tail -1)"
}
restore() { # <case> <installed version> <acks>
  q 'create table qa_live_marker (x int)'
  HOME_ERP_VERSION="$2" COMPAT_ACK="$3" MAINTENANCE_FILE=/tmp/maint.json timeout 90 $S/restore-full.sh "$DIR" >/tmp/restore.log 2>&1; rc=$?
  local state="REPLACED by the backup"
  [[ "$(q "select to_regclass('public.qa_live_marker') is not null")" == t ]] && state="UNCHANGED"
  echo; echo "### $1 | backup $(grep -o 'app_version=[^ ]*' "$DIR/INFO.txt") | installed=$2 | acks='$3'"
  grep -E '^\[compat\]|^RESULT|^FALHA|RESTAURO CONCL|nada foi alterado' /tmp/restore.log | sed -E 's/^/    /'
  echo "VERDICT $1: exit=$rc live=$state maintenance_flag=$([[ -f /tmp/maint.json ]] && echo present || echo absent)"
}
ALL=legacy,newer-version,older-schema,empty-target

reset_live; mkbackup 9.9.9;        restore E1-control-gate-fires 0.4.0-alpha.0 ""
reset_live; mkbackup 9.9.9;        restore E2-installed-stable stable ""
reset_live; mkbackup stable;       restore E3-backup-stable 0.4.0-alpha.0 ""
reset_live; mkbackup UNSET;        restore E4-backup-unknown 0.2.0 ""
reset_live; mkbackup 0.4.0;        restore E5-prerelease-ignored 0.4.0-alpha.0 ""

reset_live; fake f1 29990101000000_qa_future; mkbackup 9.9.9; unfake f1
restore E6-newer-schema stable "$ALL"
reset_live; fake f1 29990101000000_qa_branch_a; mkbackup 9.9.9; unfake f1; fake f2 29990101000000_qa_branch_b
restore E7-diverged stable "$ALL"
reset_live; mkbackup 9.9.9; fake f2 29990101000000_qa_future
restore E8-older-schema-service-acks stable "legacy,newer-version"
reset_live; mkbackup 9.9.9; sed -i '$d' "$DIR/migrations.txt"; (cd "$DIR" && sha256sum db.dump files.tar.gz counts.txt migrations.txt > SHA256SUMS)
restore E9-metadata-tampered stable "$ALL"
reset_live; fake f1 29990101000000_qa_unfinished null; mkbackup 9.9.9; unfake f1
restore E10-unfinished-migration stable "$ALL"

# Same migration NAMES, but a different checksum and an extra column in the backup.
reset_live; LAST="$(q 'select migration_name from _prisma_migrations order by 1 desc limit 1')"
SUM="$(q "select checksum from _prisma_migrations where migration_name='$LAST'")"
q "update _prisma_migrations set checksum=repeat('0',64) where migration_name='$LAST'"; q 'alter table users add column qa_future_column text'
mkbackup 9.9.9
q "update _prisma_migrations set checksum='$SUM' where migration_name='$LAST'"; q 'alter table users drop column qa_future_column'
restore E11-same-names-other-schema stable ""
echo "    after E11: users.qa_future_column in live = $(q "select count(*) from information_schema.columns where table_name='users' and column_name='qa_future_column'"); checksum of $LAST is zeros = $(q "select checksum=repeat('0',64) from _prisma_migrations where migration_name='$LAST'")"
