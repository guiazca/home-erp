#!/usr/bin/env bash
# PostgreSQL dies during the swap: the rollback is reported as done, the write lock is removed, and after a restart the instance is empty with registration open (QA image with pause points).
# usage: BKP-010.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
HOOKS=1
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s18-pg-dies-during-swap.mjs p7-no-database
