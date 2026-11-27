# Common part of the stack-based reproductions. NOT for production: it creates and DESTROYS the
# volumes of the isolated compose project home-erp-testqa. First argument: base URL of that stack.
set -euo pipefail
A="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${1:-http://127.0.0.1:18080}"
case "$BASE" in http://127.0.0.1:*) ;; *) echo "refused: loopback only" >&2; exit 2 ;; esac
port="${BASE##*:}"; port="${port%%/*}"
set +u; . "$A/harness/stack.sh" home-erp-testqa "$port"; set -u
[ "${HOOKS:-0}" = 1 ] && export HOME_ERP_IMAGE=home-erp-local-qahook
. "$A/harness/fresh.sh"
fresh || { echo "isolated stack did not start (are the local images built? see report.md)" >&2; exit 2; }
cd "$A/harness"
