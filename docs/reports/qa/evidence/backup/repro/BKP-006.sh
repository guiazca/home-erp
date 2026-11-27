#!/usr/bin/env bash
# Future-dated folders make retention delete the backup it has just reported as successful.
# usage: BKP-006.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s15-retention-future.mjs
