# Funções comuns aos scripts de backup/restauro. Não executar diretamente.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="${COMPOSE_PROJECT_NAME:-home-erp}"
COMPOSE=(docker compose -p "$PROJECT" -f "$DEPLOY_DIR/compose.prod.yaml")
TOOLS_IMAGE="${TOOLS_IMAGE:-postgres:17-bookworm}"   # tem pg_dump, pg_restore, tar e sha256sum

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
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
