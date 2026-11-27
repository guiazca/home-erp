#!/usr/bin/env bash
# Recovery (documented --skip-safety-backup) cut between the two renames, then repeated: the only copy of the
# previous state is DROPPED by the cleanup. QA image with pause points (harness/hooks).
# usage: BKP-007.sh <base url, e.g. http://127.0.0.1:18080>   exit 1 = defect present, 0 = absent
HOOKS=1
. "$(dirname "$0")/_stack.sh" "${1:-}"
exec node s16-only-copy.mjs
