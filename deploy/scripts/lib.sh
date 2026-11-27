# Funções comuns aos scripts de backup/restauro. Não executar diretamente.
#
# Dois modos:
#   docker (omissão) — para o operador no anfitrião: usa `docker compose exec`.
#   direct           — dentro do contentor `backup-agent` (HOME_ERP_MODE=direct):
#                      liga-se ao PostgreSQL por rede (PGHOST/PGUSER/PGPASSWORD/
#                      PGDATABASE) e lê os ficheiros em $FILES_DIR. Não precisa
#                      de Docker nem do seu socket.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${HOME_ERP_MODE:-docker}"
PROJECT="${COMPOSE_PROJECT_NAME:-home-erp}"
COMPOSE=(docker compose -p "$PROJECT" -f "$DEPLOY_DIR/compose.prod.yaml")
TOOLS_IMAGE="${TOOLS_IMAGE:-postgres:17-bookworm}"   # tem pg_dump, pg_restore, tar e sha256sum

die() { echo "FALHA: $*" >&2; exit 1; }

# bad_set <set> <reason>: the set itself is shown to be bad, so it loses its
# rehearsal mark. A failure of the environment must use `die`: the mark is what
# keeps retention away from the set that is proven to restore.
bad_set() { rm -f -- "$1/REHEARSED" 2>/dev/null || true; shift; die "$@"; }

# Originals missing or altered when the set was made (a safety backup may have
# them). Prints the number, or nothing.
damaged_originals() { sed -nE 's/.*originals_damaged=0*([1-9][0-9]*).*/\1/p' "$1/INFO.txt" 2>/dev/null | head -1; }

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

size_of() { wc -c < "$1" | tr -d ' '; }

# Uma só operação destrutiva/volumosa de cada vez, mesmo entre processos.
lock_operation() {
  [[ -n "${OPERATION_LOCK:-}" ]] || return 0
  # restore-full.sh holds the lock for the whole recovery, scripts it calls included.
  [[ "${HOME_ERP_LOCK_HELD:-}" != 1 ]] || return 0
  exec 9>"$OPERATION_LOCK"
  flock -n 9 || { echo "FALHA: já existe outra operação de backup/restauro em curso." >&2; exit 75; }
}

# Contagens usadas para comparar a base original com a restaurada.
COUNT_SQL="select 'users', count(*) from users
 union all select 'households', count(*) from households
 union all select 'financial_accounts', count(*) from financial_accounts
 union all select 'transactions', count(*) from transactions
 union all select 'postings', count(*) from postings
 union all select 'import_batches', count(*) from import_batches
 union all select 'file_objects', count(*) from file_objects
 order by 1"

# Migrations Prisma concluídas (esquema) — base da verificação de compatibilidade.
MIG_SQL="select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by migration_name"
UNFIN_SQL="select count(*) from _prisma_migrations where finished_at is null and rolled_back_at is null"

FILES_SQL='select "householdId" || chr(47) || "storageKey", sha256 from file_objects'

# Ficheiros temporários de restauro nunca entram num backup.
TAR_EXCLUDES=(--exclude='./.pre-restore-*' --exclude='./.restore-staging-*')

# ---- Operações sobre a stack em execução ----------------------------------
# db_session < sql ; db_dump <snapshot> > ficheiro ; files_pack <saída.tar.gz> ;
# archive_sums <arquivo> (imprime "caminho sha" de cada ficheiro arquivado)
#
# The command run by GNU tar for each archived file (see archive_sums).
TAR_SUM_CMD='printf "%s %s\n" "$TAR_FILENAME" "$(sha256sum | cut -d" " -f1)"'

# GNU tar exits with 1 when something changed while it was reading, which an
# import during the backup does. That alone must not fail the backup: every
# original the database refers to is then checked inside the archive. 2 and above
# are real errors.
pack_status() {
  local rc=0
  "$@" || rc=$?
  [[ "$rc" -le 1 ]] || return "$rc"
  [[ "$rc" == 0 ]] || echo "[backup] ficheiros mudaram durante o arquivo (ex.: uma importação); os originais são conferidos a seguir" >&2
}

if [[ "$MODE" == direct ]]; then
  : "${FILES_DIR:?FILES_DIR em falta}"
  db_session() { psql -X -q -At -F' ' -v ON_ERROR_STOP=1; }
  db_dump()    { pg_dump -Fc --no-owner --snapshot="$1"; }
  files_pack() { pack_status tar czf "$1" "${TAR_EXCLUDES[@]}" -C "$FILES_DIR" .; }
  # An empty scratch directory: with --to-command, tar still creates directories.
  archive_sums() {
    local scratch rc=0
    scratch="$(mktemp -d)"
    tar -xzf "$1" -C "$scratch" --to-command="$TAR_SUM_CMD" || rc=$?
    rm -rf -- "$scratch"
    return "$rc"
  }
  dump_tables() { pg_restore --list < "$1" | grep -c ' TABLE ' || true; }

  # run_compat <dir do backup> <ficheiro com as migrations da base restaurada> <n.º por concluir> <pasta de trabalho>
  # Compara o esquema do backup (lido do dump restaurado) com o da base de destino e
  # com os metadados do backup. Código 4 = incompatível/não comprovadamente seguro.
  run_compat() {
    local dir="$1" meta=none live="$4/live.mig" bver
    [[ -f "$dir/migrations.txt" ]] && meta="$dir/migrations.txt"
    psql -X -q -At -v ON_ERROR_STOP=1 -d "$PGDATABASE" -c "$MIG_SQL" > "$live" 2>/dev/null || live=none
    bver="$(sed -n 's/.*app_version=\([^ ]*\).*/\1/p' "$dir/INFO.txt" | head -1)"
    node "${AGENT_DIST:-/opt/home-erp/agent}/compat-cli.js" --backup-migrations "$2" --backup-unfinished "$3" \
      --live-migrations "$live" --metadata "$meta" --backup-version "${bver:-unknown}" \
      --current-version "${HOME_ERP_VERSION:-unknown}" --ack "${COMPAT_ACK:-}"
  }
else
  db_session() {
    "${COMPOSE[@]}" exec -T postgres sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -X -q -At -F" " -v ON_ERROR_STOP=1'
  }
  db_dump() {
    "${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --snapshot="$1"' sh "$1"
  }
  archive_sums() {
    docker run --rm -i -w /tmp "$TOOLS_IMAGE" tar -xzf - --to-command="$TAR_SUM_CMD" < "$1"
  }
  files_pack() {
    pack_status docker run --rm -v "${PROJECT}-files:/data:ro" -v "$(dirname "$1"):/out" "$TOOLS_IMAGE" \
      tar czf "/out/$(basename "$1")" "${TAR_EXCLUDES[@]}" -C /data .
  }
  dump_tables() { docker run --rm -i "$TOOLS_IMAGE" pg_restore --list < "$1" | grep -c ' TABLE ' || true; }
  run_compat() { echo "[compat] verificação de compatibilidade só disponível no modo direto (backup-agent)"; }
fi

# ---- One instant of the database ------------------------------------------
# The dump and everything it is compared with must describe the same instant:
# otherwise a write in between makes a "successful" backup unrestorable. A
# session exports a snapshot and stays open while it is in use. It reads from a
# pipe, so it ends (and releases the snapshot) if this script dies.
SNAPSHOT_ID=""; SNAPSHOT_PID=""; SNAPSHOT_DIR=""
snapshot_open() {
  SNAPSHOT_DIR="$(mktemp -d)"
  mkfifo "$SNAPSHOT_DIR/in" "$SNAPSHOT_DIR/out"
  # 9>&-: the session must not keep the operation lock if it outlives the script.
  db_session < "$SNAPSHOT_DIR/in" > "$SNAPSHOT_DIR/out" 9>&- &
  SNAPSHOT_PID=$!
  exec 7> "$SNAPSHOT_DIR/in" 8< "$SNAPSHOT_DIR/out"
  printf '%s\n' 'begin isolation level repeatable read read only;' 'select pg_export_snapshot();' >&7
  IFS= read -r -t 60 SNAPSHOT_ID <&8 || die "não foi possível obter um instante consistente da base"
  [[ "$SNAPSHOT_ID" =~ ^[0-9A-F]+(-[0-9A-F]+)+$ ]] || die "identificador de snapshot inesperado"
}

snapshot_close() {
  [[ -n "$SNAPSHOT_PID" ]] || return 0
  # If the session already died the write fails and the wait below reports it.
  # SIGPIPE is ignored, in a subshell, so that it does not end this script first.
  ( trap '' PIPE; printf '%s\n' 'commit;' '\q' >&7 ) 2>/dev/null || true
  exec 7>&- 8<&-
  local rc=0
  wait "$SNAPSHOT_PID" || rc=$?
  SNAPSHOT_PID=""
  rm -rf -- "$SNAPSHOT_DIR"
  return "$rc"
}

# Runs one query as of the exported snapshot.
snapshot_query() {
  printf '%s\n' 'begin isolation level repeatable read read only;' \
    "set transaction snapshot '$SNAPSHOT_ID';" "$1;" 'commit;' | db_session
}

# check_archive_sums <"caminho sha" do arquivo> <"caminho sha" esperados>
# Prints how many expected files are missing from the archive or differ. A line
# that cannot be read as "path sha" counts as bad: nothing is skipped.
check_archive_sums() {
  awk '
    FILENAME == ARGV[1] { path = $1; sub(/^\.\//, "", path); archived[path] = $2; next }
    NF == 0 { next }
    NF != 2 { print "UNREADABLE original row" > "/dev/stderr"; bad++; next }
    archived[$1] != $2 { print "MISMATCH " $1 > "/dev/stderr"; bad++ }
    END { print bad + 0 }
  ' "$1" "$2"
}

# plan_retention <destination> <keep> <current stamp>
# Prints the sets retention may delete. Only complete regular sets with intact
# originals and a date not after the current backup count; anything else is
# neither counted nor deleted. Beyond the newest <keep>, the newest rehearsed set
# is kept too: it is the one proven to restore. The backup-agent shows the same
# rule (planRetention in backups.ts); a test compares the two.
plan_retention() {
  local root="$1" keep="$2" now="$3"
  { cd "$root" 2>/dev/null && ls -1 | sort -r; } | {
    local name set file kept=0 proven=0 is_proven complete
    while IFS= read -r name; do
      [[ "$name" =~ ^home-erp-[0-9]{8}T[0-9]{6}Z$ ]] || continue
      set="$root/$name"
      [[ -d "$set" && ! -L "$set" ]] || continue
      [[ ! "${name#home-erp-}" > "$now" ]] || continue
      complete=1
      for file in db.dump files.tar.gz counts.txt SHA256SUMS INFO.txt; do [[ -f "$set/$file" && -s "$set/$file" ]] || complete=0; done
      [[ "$complete" == 1 ]] || continue
      if grep -qw 'meta=2' "$set/INFO.txt" && [[ ! -f "$set/migrations.txt" ]]; then continue; fi
      if grep -qE 'originals_damaged=0*[1-9]' "$set/INFO.txt"; then continue; fi
      kept=$((kept + 1))
      is_proven=0
      if [[ "$proven" == 0 && -f "$set/REHEARSED" ]]; then proven=1; is_proven=1; fi
      if [[ "$kept" -gt "$keep" && "$is_proven" == 0 ]]; then printf '%s\n' "$name"; fi
    done
  }
}

# Confere o SHA-256 de cada ficheiro listado ("caminho sha") sob um diretório.
# Imprime o número de falhas.
check_files_sha() {
  local root="$1" list="$2" bad=0 n=0 path sum got
  while read -r path sum; do
    [[ -z "$path" ]] && continue
    n=$((n+1))
    got="$(sha256_of "$root/$path" 2>/dev/null || true)"
    [[ "$got" == "$sum" ]] || { echo "MISMATCH $path" >&2; bad=$((bad+1)); }
  done < "$list"
  echo "$n ficheiros conferidos" >&2
  echo "$bad"
}
