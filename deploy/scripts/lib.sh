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

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

size_of() { wc -c < "$1" | tr -d ' '; }

# Uma só operação destrutiva/volumosa de cada vez, mesmo entre processos.
lock_operation() {
  [[ -n "${OPERATION_LOCK:-}" ]] || return 0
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

FILES_SQL='select "householdId" || chr(47) || "storageKey", sha256 from file_objects'

# Ficheiros temporários de restauro nunca entram num backup.
TAR_EXCLUDES=(--exclude='./.pre-restore-*' --exclude='./.restore-staging-*')

# ---- Operações sobre a stack em execução ----------------------------------
# db_dump > ficheiro ; db_counts > ficheiro ; files_pack <saída.tar.gz>
if [[ "$MODE" == direct ]]; then
  : "${FILES_DIR:?FILES_DIR em falta}"
  db_dump()   { pg_dump -Fc --no-owner; }
  db_counts() { psql -X -q -At -F' ' -v ON_ERROR_STOP=1 -c "$COUNT_SQL"; }
  files_pack() { tar czf "$1" "${TAR_EXCLUDES[@]}" -C "$FILES_DIR" .; }
  dump_tables() { pg_restore --list < "$1" | grep -c ' TABLE ' || true; }
else
  db_dump()   { "${COMPOSE[@]}" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner'; }
  db_counts() { "${COMPOSE[@]}" exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F" " -c "'"$COUNT_SQL"'"'; }
  files_pack() {
    docker run --rm -v "${PROJECT}-files:/data:ro" -v "$(dirname "$1"):/out" "$TOOLS_IMAGE" \
      tar czf "/out/$(basename "$1")" "${TAR_EXCLUDES[@]}" -C /data .
  }
  dump_tables() { docker run --rm -i "$TOOLS_IMAGE" pg_restore --list < "$1" | grep -c ' TABLE ' || true; }
fi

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
