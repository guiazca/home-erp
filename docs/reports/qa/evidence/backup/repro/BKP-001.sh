#!/usr/bin/env bash
# A backup taken while expenses are being registered reports success and cannot be restored.
# usage: BKP-001.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s1-write-during-backup.mjs expenses 3 20
