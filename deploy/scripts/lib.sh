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

# check_archive_members <arquivo.tar.gz>: refuses an archive whose members could write
# outside the folder they are extracted into (RV-05): links (symbolic or hard), devices,
# absolute names and «..». Only regular files and folders are accepted. Prints the
# first refused member and returns 1.
check_archive_members() {
  local archive="$1" listing names line name
  # The listing is read as a whole first: a corrupt archive must fail here, not look empty.
  listing="$(tar -tvzf "$archive")" || return 1
  while IFS= read -r line; do
    case "${line:0:1}" in
      -|d|'') ;;
      *) echo "FALHA: membro não aceite no arquivo (tipo «${line:0:1}»): $line" >&2; return 1 ;;
    esac
  done <<< "$listing"
  names="$(tar -tzf "$archive")" || return 1
  while IFS= read -r name; do
    case "$name" in
      /*|../*|*/../*|..) echo "FALHA: caminho não aceite no arquivo: $name" >&2; return 1 ;;
    esac
  done <<< "$names"
  return 0
}

# wait_pg_ready <container>: the final PostgreSQL server listens on TCP. During
# initialisation a temporary server answers only on its Unix socket, so a check
# over the socket can pass before the real server exists (CON-017). Fails when
# the server never answers over TCP, instead of starting the restore anyway.
wait_pg_ready() {
  local name="$1" _
  for _ in $(seq 1 30); do
    docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d restore >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

# Uma só operação destrutiva/volumosa de cada vez, mesmo entre processos (BKP-015).
# Lock is exclusive and survives script exit due to file descriptor persistence.
lock_operation() {
  [[ -n "${OPERATION_LOCK:-}" ]] || return 0
  # restore-full.sh holds the lock for the whole recovery, scripts it calls included.
  [[ "${HOME_ERP_LOCK_HELD:-}" != 1 ]] || return 0
  # Create lock file with restrictive permissions if it doesn't exist
  if [[ ! -e "$OPERATION_LOCK" ]]; then
    touch "$OPERATION_LOCK" 2>/dev/null || { echo "FALHA: não foi possível criar o ficheiro de bloqueio." >&2; exit 75; }
    chmod 600 "$OPERATION_LOCK" 2>/dev/null || true
  fi
  exec 9>"$OPERATION_LOCK"
  # flock -n: non-blocking, returns immediately if lock is held
  # flock -x: exclusive lock (default)
  flock -n 9 || { echo "FALHA: já existe outra operação de backup/restauro em curso." >&2; exit 75; }
  # Mark that we hold the lock by keeping FD 9 open
  export HOME_ERP_LOCK_FD=9
}

# Contagens usadas para comparar a base original com a restaurada.
COUNT_SQL="select 'users', count(*) from core.users
 union all select 'households', count(*) from core.households
 union all select 'financial_accounts', count(*) from finance.financial_accounts
 union all select 'transactions', count(*) from finance.transactions
 union all select 'postings', count(*) from finance.postings
 union all select 'import_batches', count(*) from finance.import_batches
 union all select 'file_objects', count(*) from core.file_objects
 order by 1"

# Migrations Prisma concluídas (esquema) — base da verificação de compatibilidade.
MIG_SQL="select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by migration_name"
UNFIN_SQL="select count(*) from _prisma_migrations where finished_at is null and rolled_back_at is null"

FILES_SQL='select "householdId" || chr(47) || "storageKey", sha256 from core.file_objects'

# Ficheiros temporários de restauro nunca entram num backup. Nem a marca da
# instalação (instance/installation.ts na API): diz que *esta* instalação já teve
# dados, e não pertence a nenhum conjunto.
INSTALLATION_MARKER='.home-erp-installation'
TAR_EXCLUDES=(--exclude='./.pre-restore-*' --exclude='./.restore-staging-*' --exclude="./$INSTALLATION_MARKER")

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
  # Never 0: «not checked» is not «compatible». Same code as a refusal, so that a caller that
  # stops on a refusal also stops here (senior review L09-03).
  run_compat() {
    echo "[compat] compatibilidade NÃO verificada: a verificação só existe no modo direto (backup-agent)" >&2
    return 4
  }
fi

# ---- State of the databases around a live restore (direct mode only) --------
adm() { psql -X -q -At -v ON_ERROR_STOP=1 -d postgres "$@"; }
app_psql() { psql -X -q -At -F' ' -v ON_ERROR_STOP=1 -d "$1" "${@:2}"; }

# 0 exists · 1 does not · 2 PostgreSQL could not be asked. «Could not ask» is never
# «does not exist»: reading it so lifted the write block over a half-done restore.
db_state() {
  local n
  n="$(adm -c "select count(*) from pg_database where datname='$1'")" || return 2
  case "$n" in 1) return 0 ;; 0) return 1 ;; *) return 2 ;; esac
}
# Number of users in a database (0: it holds no installation). Fails if it cannot tell.
user_count() {
  local table
  table="$(app_psql "$1" -c "select to_regclass('core.users') is not null")" || return 2
  [[ "$table" == t ]] || { echo 0; return 0; }
  app_psql "$1" -c 'select count(*) from core.users' || return 2
}

# A swap marks both databases before renaming them: the copy it sets aside and the
# restored one that takes the name, as belonging to a restore that has not
# finished. Verification clears the restored one and turns the copy into replaced.
# The restored one carries the mark too because over a missing database there is no
# copy to carry it. A copy with no mark comes from an earlier version, or from a
# restore that must not decide anything about it. The marks only say which copies
# may still be the only one with the current data: no restore removes a copy.
PENDING_MARK='home-erp: set aside by a restore that has not finished'
REPLACED_MARK='home-erp: replaced by a completed restore'
MARK_SQL="coalesce(shobj_description(oid, 'pg_database'), '')"
# Condition matching the names of the copies of a database.
# The optional -N is the collision suffix of get_unique_stamp (BKP-021).
pre_restore_where() { printf "datname ~ '^%s_pre_restore_[0-9]{8}T[0-9]{6}Z(-[0-9]+)?$'" "$1"; }
# Newest first: the timestamp, then the collision suffix as a number (-10 after -9).
# A plain text sort gets that wrong. NULLS LAST keeps names that are not copies last.
copy_order() { printf "substring(datname from '[0-9]{8}T[0-9]{6}Z') desc nulls last, coalesce(nullif(substring(datname from 'Z-([0-9]+)\$'), ''), '0')::bigint desc nulls last"; }
# newest_copy <db> [extra condition]: prints a name, or nothing.
newest_copy() { adm -c "select datname from pg_database where $(pre_restore_where "$1") ${2:+and $2} order by $(copy_order) limit 1"; }

# check_interrupted_state <db> <stamp>
# A restore cut half way can leave the database closed to connections, or the data
# only in `_pre_restore_` with the database missing (or recreated empty by whatever
# started afterwards). A closed database is reopened first: read as empty, it led
# to skipping the safety backup and the current access. Going on over a missing or
# empty one would make that look like the normal state: then this prints why and
# how to put a copy back, and fails, and the caller keeps the writes blocked. In
# doubt it fails. No data is changed, and nothing is recovered, renamed or removed.
check_interrupted_state() {
  local db="$1" stamp="$2" rc=0 users open live leftover pending unfinished newest proposed why list
  local unsure="[restore] PARADO: não foi possível consultar o PostgreSQL para saber se há um restauro por terminar. Nada foi alterado nos dados, e as escritas ficam bloqueadas."
  db_state "$db" || rc=$?
  [[ "$rc" != 2 ]] || { echo "$unsure" >&2; return 1; }
  if [[ "$rc" == 0 ]]; then
    open="$(adm -c "select datallowconn from pg_database where datname='$db'")" || { echo "$unsure" >&2; return 1; }
    if [[ "$open" != t ]]; then
      adm -c "ALTER DATABASE \"${db}\" WITH ALLOW_CONNECTIONS true" >/dev/null || { echo "$unsure" >&2; return 1; }
      echo "[restore] a base «${db}» estava fechada a ligações, como a deixa um restauro interrompido: foi reaberta, sem alterar dados." >&2
    fi
    live="$(adm -c "select $MARK_SQL from pg_database where datname='$db'")" || { echo "$unsure" >&2; return 1; }
    [[ "$live" != "$PENDING_MARK" ]] || echo "[restore] AVISO: a base «${db}» tem a marca de um restauro que não terminou (posta por ele, ou reposta à mão a partir dele). Os ficheiros no volume podem não lhe corresponder, e alguns podem não existir noutro sítio. Antes de apagar à mão o que quer que seja, comprove que não faz falta." >&2
  fi
  leftover="$(newest_copy "$db" "$MARK_SQL <> '$REPLACED_MARK'")" || { echo "$unsure" >&2; return 1; }
  [[ -n "$leftover" ]] || return 0
  pending="$(newest_copy "$db" "$MARK_SQL = '$PENDING_MARK'")" || { echo "$unsure" >&2; return 1; }
  if [[ "$rc" == 0 ]]; then
    users="$(user_count "$db")" || { echo "$unsure" >&2; return 1; }
    if [[ "$users" != 0 ]]; then
      [[ -z "$pending" ]] || {
        echo "[restore] AVISO: a cópia «${pending}» foi posta de lado por um restauro que não terminou. Pode ter dados mais recentes do que a base em uso. Os ficheiros desse estado podem estar na raiz do volume ou em qualquer pasta .pre-restore-* ou .restore-staging-*, seja qual for a data, e podem estar divididos."
        echo "[restore] AVISO: enquanto ela tiver esse nome, este aviso repete-se. Depois de confirmar o que contém, dê-lhe um nome fora do formato (por exemplo «${db}_guardada»)."
      } >&2
      return 0
    fi
  fi
  newest="$(newest_copy "$db")" || { echo "$unsure" >&2; return 1; }
  unfinished="$(adm -c "select count(*) from pg_database where $(pre_restore_where "$db") and $MARK_SQL = '$PENDING_MARK'")" \
    || { echo "$unsure" >&2; return 1; }
  # A command is only filled in when there is no doubt about which copy: an older
  # one is never offered over a newer one, whatever their marks say, and of two
  # unfinished restores either may be the one with the current data.
  if [[ "$unfinished" -gt 1 ]]; then
    proposed='<cópia escolhida>'
    why="Há ${unfinished} cópias de restauros que não terminaram, e não é possível saber qual tem os dados atuais: compare-as e substitua ${proposed} nos comandos abaixo."
  elif [[ -z "$pending" ]]; then
    proposed="$newest"; why="Os comandos abaixo repõem «${newest}», a mais recente: confirme que é a que quer."
  elif [[ "$pending" == "$newest" ]]; then
    proposed="$pending"; why="Os comandos abaixo repõem «${pending}», a de um restauro que não terminou: confirme que é a que quer."
  else
    proposed='<cópia escolhida>'
    why="A cópia de um restauro que não terminou («${pending}») não é a mais recente, e não é possível saber qual tem os dados atuais: compare-as e substitua ${proposed} nos comandos abaixo."
  fi
  list="$(adm -c "select '  ' || datname || ' · ' || case $MARK_SQL when '$PENDING_MARK' then 'de um restauro que não terminou' when '$REPLACED_MARK' then 'substituída por um restauro concluído' else 'sem marca (versão anterior, ou guardada sem decisão)' end from pg_database where $(pre_restore_where "$db") order by $(copy_order)")" \
    || { echo "$unsure" >&2; return 1; }
  {
    echo "[restore] PARADO: a base «${db}» está em falta ou vazia, e há cópias que um restauro concluído não substituiu. Uma das cópias pode ser a única com os dados atuais."
    echo "Cópias, da mais recente para a mais antiga:"
    echo "$list"
    echo "Antes de executar qualquer comando, copie todas as bases (uma base fechada a ligações fica de fora do pg_dumpall: reabra-a primeiro) e o volume de ficheiros inteiro."
    echo "Nada foi alterado nos dados, e as escritas ficam bloqueadas. ${why} Pare o web, a api e o backup-agent, e execute-os no PostgreSQL (base «postgres»):"
    [[ "$rc" != 0 ]] || echo "  ALTER DATABASE \"${db}\" RENAME TO \"${db}_empty_${stamp}\";"
    echo "  ALTER DATABASE \"${proposed}\" RENAME TO \"${db}\";"
    echo "  ALTER DATABASE \"${db}\" WITH ALLOW_CONNECTIONS true;"
    # A copy put back by hand is not a verified state: the next restore keeps it.
    echo "  COMMENT ON DATABASE \"${db}\" IS '${PENDING_MARK}';"
    echo "A última linha marca a base reposta como não verificada."
    echo "Os ficheiros desse estado podem estar na raiz do volume ou em qualquer pasta .pre-restore-* ou .restore-staging-*, seja qual for a data: confirme antes de repetir o restauro."
    echo "Se não quiser repor nenhuma, não as apague: dê a cada cópia sem a marca de substituída um nome fora do formato (por exemplo «${db}_guardada»)."
    echo "Depois repita o restauro. Ver docs/operations/09-backup-e-restauracao.md."
  } >&2
  return 1
}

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
# originals, at least one user in their counts and a date not after the current
# backup count; anything else is neither counted nor deleted. Beyond the newest <keep>, the newest rehearsed set
# is kept too: it is the one proven to restore. The backup-agent shows the same
# rule (planRetention in backups.ts); a test compares the two.
plan_retention() {
  local root="$1" keep="$2" now="$3"
  { cd "$root" 2>/dev/null && ls -1 | sort -r; } | {
    local name backup_set file kept=0 proven=0 is_proven complete
    while IFS= read -r name; do
      [[ "$name" =~ ^home-erp-[0-9]{8}T[0-9]{6}Z$ ]] || continue
      backup_set="$root/$name"
      [[ -d "$backup_set" && ! -L "$backup_set" ]] || continue
      [[ ! "${name#home-erp-}" > "$now" ]] || continue
      complete=1
      for file in db.dump files.tar.gz counts.txt SHA256SUMS INFO.txt; do [[ -f "$backup_set/$file" && -s "$backup_set/$file" ]] || complete=0; done
      [[ "$complete" == 1 ]] || continue
      if grep -qw 'meta=2' "$backup_set/INFO.txt" && [[ ! -f "$backup_set/migrations.txt" ]]; then continue; fi
      if grep -qE 'originals_damaged=0*[1-9]' "$backup_set/INFO.txt"; then continue; fi
      # A database that lost every user still makes backups that succeed. Counted,
      # they would push the good ones out; what does not show a user never counts.
      grep -qE '^users [1-9][0-9]*$' "$backup_set/counts.txt" 2>/dev/null || continue
      kept=$((kept + 1))
      is_proven=0
      if [[ "$proven" == 0 && -f "$backup_set/REHEARSED" ]]; then proven=1; is_proven=1; fi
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

# ---- Restos de operações interrompidas (BKP-013) ---------------------------
# remove_stale_restore_leftovers <base> <pasta de ficheiros> <identificador da execução atual>
# Apaga o que um restauro cortado a meio deixa e que nunca chegou a ser estado nem
# backup: a base `<base>_restore_<data>` (ainda não trocada pela restaurada) e a
# pasta `.restore-staging-<data>` (cópia de ficheiros de um backup, ainda não movida).
# Nunca apaga: as cópias `_pre_restore_` nem as pastas `.pre-restore-*` (o estado
# substituído, decisão do proprietário), nada com outro nome, a execução atual, uma
# base com ligações abertas, nem o que uma ligação simbólica aponta. O chamador tem
# de ter o bloqueio de operações. Nunca falha: sem resposta do PostgreSQL, não apaga
# bases e segue.
remove_stale_restore_leftovers() {
  local db="$1" files="$2" current="$3" name list users entry re
  [[ "$db" =~ ^[A-Za-z0-9_]+$ && -d "$files" ]] || return 0
  re="^${db}_restore_[0-9]{8}T[0-9]{6}Z(-[0-9]+)?$"
  if ! list="$(adm -c "select datname from pg_database where datname ~ '^${db}_restore_[0-9]{8}T[0-9]{6}Z(-[0-9]+)?\$' order by datname")"; then
    echo "[restore] aviso: não foi possível listar as bases de restauros que não terminaram; nenhuma é apagada." >&2
    list=""
  fi
  while IFS= read -r name; do
    [[ -n "$name" && "$name" =~ $re && "$name" != "${db}_restore_${current}" ]] || continue
    if ! users="$(adm -c "select count(*) from pg_stat_activity where datname='$name'")"; then
      echo "[restore] aviso: não foi possível ver as ligações a «$name»; não é apagada." >&2
      continue
    fi
    if [[ "$users" != 0 ]]; then
      echo "[restore] «$name» tem ligações abertas: não é apagada." >&2
      continue
    fi
    if adm -c "DROP DATABASE IF EXISTS \"$name\" WITH (FORCE)" >/dev/null; then
      echo "[restore] apagada a base de um restauro que não terminou: «$name»." >&2
    else
      echo "[restore] aviso: não foi possível apagar a base «$name»." >&2
    fi
  done <<< "$list"

  # Só diretórios reais: find não segue ligações simbólicas, e rm -rf não toca no que estiver ao lado.
  while IFS= read -r -d '' entry; do
    name="$(basename "$entry")"
    re="^\.restore-staging-[0-9]{8}T[0-9]{6}Z(-[0-9]+)?$"
    [[ "$name" =~ $re && "$name" != ".restore-staging-${current}" ]] || continue
    if rm -rf -- "$entry"; then
      echo "[restore] apagada a pasta de preparação de um restauro que não terminou: «$name»." >&2
    else
      echo "[restore] aviso: não foi possível apagar a pasta «$name»." >&2
    fi
  done < <(find "$files" -mindepth 1 -maxdepth 1 -type d -name '.restore-staging-*' -print0)
  return 0
}
