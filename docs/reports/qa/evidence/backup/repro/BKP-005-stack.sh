#!/usr/bin/env bash
# Prepares a FRESH local 0.3.0 stack (isolated project home-erp-testupg) with the documented
# mitigation applied, then runs BKP-005.mjs against it.  usage: BKP-005-stack.sh [base url]
set -euo pipefail
A="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${1:-http://127.0.0.1:18095}"; port="${BASE##*:}"
set +u; . "$A/harness/stack.sh" home-erp-testupg "$port" 0.3.0; set -u
cd "$A/src-0.3.0"
docker compose -p home-erp-testupg -f deploy/compose.prod.yaml down -v >/dev/null 2>&1 || true
docker compose -p home-erp-testupg -f deploy/compose.prod.yaml up -d --wait --wait-timeout 200 >/dev/null 2>&1
cd "$A/mitigation-deploy/deploy"
docker compose -p home-erp-testupg -f compose.prod.yaml -f mitigations/xff-0.3.0/compose.yaml up -d --no-deps web >/dev/null 2>&1
sleep 6
echo "--- the product's own verify.sh:"; ./mitigations/xff-0.3.0/verify.sh "$BASE"
echo "--- bypass:"; exec node "$A/repro/BKP-005.mjs" "$BASE" 3
